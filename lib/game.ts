import { randomBytes, randomInt, scrypt as _scrypt, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import type { Db, Q } from "./db.ts";
import { knownService, type Message, type Sub } from "./push.ts";
import { SIGNS } from "./signs.ts";
import { addDays, dayOf, weekOf, ZONE } from "./time.ts";
import {
  closeWeek, countedGoals, DECIDE_HOURS, JUDGE_MAX, JUDGE_POINTS, majority, score, streakBonus, verdict, type GoalRow, type WeekStatus,
} from "./rules.ts";

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;

/** Fehler, dessen Text der Nutzer sehen darf. */
export class Oops extends Error {}

export interface User { id: number; name: string; color: number; is_admin: boolean; created_at: Date }
const USER = "id, name, color, is_admin, created_at";
const GOAL = "id, user_id, kind, title, per_week, start_weight, target_weight, start_week::text, warmup, end_week::text";

const clean = (s: unknown, max: number) => String(s ?? "").trim().replace(/\s+/g, " ").slice(0, max);
export const event = (q: Q, kind: string, user: number, text: string, now: Date, week: string | null = null) =>
  q("insert into events(kind,user_id,text,created_at,week) values($1,$2,$3,$4,$5)", [kind, user, text, now, week]);

/** Legt eine Benachrichtigung bereit, verschickt wird sie nach dem Speichern (siehe push.ts). */
const queue = (q: Q, user: number, m: Message, now: Date) =>
  q("insert into outbox(user_id,title,body,url,tag,created_at) values($1,$2,$3,$4,$5,$6)", [user, m.title, m.body, m.url, m.tag, now]);

/* ---------- Konto ---------- */

async function hashPass(p: string) {
  const salt = randomBytes(16);
  return salt.toString("hex") + ":" + (await scrypt(p, salt, 32)).toString("hex");
}
async function checkPass(p: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await scrypt(p, Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const code = () => randomBytes(9).toString("base64url");

function nameOk(name: string) {
  const n = clean(name, 24);
  if (n.length < 2) throw new Oops("Der Name braucht mindestens 2 Zeichen.");
  return n;
}
function credentials(name: string, pass: string) {
  const n = nameOk(name);
  if (pass.length < 8) throw new Oops("Das Passwort braucht mindestens 8 Zeichen.");
  if (pass.length > 200) throw new Oops("Das Passwort ist zu lang.");
  return n;
}

export async function getCrew(d: Db) {
  return (await d.q<{ name: string; invite_code: string; pot_amount: number; open_signup: boolean }>("select name, invite_code, pot_amount, open_signup from crew"))[0];
}

const MAX_MEMBERS = 30;
async function addUser(q: Q, name: string, hash: string, admin: boolean, now: Date) {
  const [{ n }] = await q<{ n: number }>("select count(*)::int n from users");
  if (n >= MAX_MEMBERS) throw new Oops("Die Gruppe ist voll.");
  const [u] = await q<User>(
    `insert into users(name,name_key,pass_hash,color,is_admin,created_at) values($1,$2,$3,$4,$5,$6)
     on conflict(name_key) do nothing returning ${USER}`,
    [name, name.toLowerCase(), hash, n % 6, admin, now]);
  if (!u) throw new Oops("Diesen Namen gibt es schon.");
  await event(q, "join", u.id, admin ? "hat die Gruppe gegründet" : "ist dabei", now);
  return u;
}

export async function createCrew(d: Db, crew: string, name: string, pass: string, now = new Date()) {
  const c = clean(crew, 30);
  if (c.length < 2) throw new Oops("Gebt eurer Gruppe einen Namen.");
  const n = credentials(name, pass);
  const hash = await hashPass(pass);
  return d.tx(async (q) => {
    const r = await q("insert into crew(name,invite_code,created_at) values($1,$2,$3) on conflict do nothing returning id", [c, code(), now]);
    if (!r.length) throw new Oops("Die Gruppe gibt es schon. Lass dir den Einladungslink schicken.");
    return addUser(q, n, hash, true, now);
  });
}

export async function joinCrew(d: Db, invite: string, name: string, pass: string, now = new Date()) {
  const crew = await getCrew(d);
  if (!crew || crew.invite_code !== invite) throw new Oops("Dieser Einladungslink ist nicht mehr gültig.");
  const n = credentials(name, pass);
  const hash = await hashPass(pass);
  return d.tx((q) => addUser(q, n, hash, false, now));
}

/** Registrieren ohne Einladungslink, solange die Gruppe das offen lässt. */
export async function register(d: Db, name: string, pass: string, now = new Date()) {
  const crew = await getCrew(d);
  if (!crew?.open_signup) throw new Oops("Die Registrierung ist gerade geschlossen.");
  return joinCrew(d, crew.invite_code, name, pass, now);
}
export async function setSignup(d: Db, me: User, open: boolean) {
  if (!me.is_admin) throw new Oops("Das darf nur ein Admin.");
  await d.q("update crew set open_signup=$1", [open]);
}
/** Löscht die Person mit allen Beweisen, Fotos und Punkten. */
export async function removeMember(d: Db, me: User, target: number) {
  if (!me.is_admin) throw new Oops("Das darf nur ein Admin.");
  if (target === me.id) throw new Oops("Dich selbst kannst du nicht entfernen.");
  await d.q("delete from users where id=$1", [target]);
}

export async function login(d: Db, name: string, pass: string, now = new Date()) {
  const key = clean(name, 24).toLowerCase();
  const since = new Date(+now - 15 * 60000);
  await d.q("delete from login_attempts where at < $1", [since]);
  const [{ n }] = await d.q<{ n: number }>("select count(*)::int n from login_attempts where name_key=$1", [key]);
  if (n >= 10) throw new Oops("Zu viele Versuche. Probier es in 15 Minuten nochmal.");
  const [u] = await d.q<User & { pass_hash: string }>(`select ${USER}, pass_hash from users where name_key=$1`, [key]);
  if (!u || pass.length > 200 || !(await checkPass(pass, u.pass_hash))) {
    await d.q("insert into login_attempts values($1,$2)", [key, now]);
    throw new Oops("Name oder Passwort stimmt nicht.");
  }
  await d.q("delete from login_attempts where name_key=$1", [key]);
  return u as User;
}

export const SESSION_DAYS = 90;
export async function openSession(d: Db, user: number, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  await d.q("delete from sessions where expires_at < $1", [now]);
  await d.q("insert into sessions values($1,$2,$3)", [sha(token), user, new Date(+now + SESSION_DAYS * 864e5)]);
  return token;
}
export async function userBySession(d: Db, token: string, now = new Date()) {
  return (await d.q<User>(
    "select u.id,u.name,u.color,u.is_admin,u.created_at from sessions s join users u on u.id=s.user_id where token_hash=$1 and expires_at>$2",
    [sha(token), now]))[0];
}
export const closeSession = (d: Db, token: string) => d.q("delete from sessions where token_hash=$1", [sha(token)]);

export async function changePassword(d: Db, user: number, old: string, next: string) {
  const [u] = await d.q<{ pass_hash: string }>("select pass_hash from users where id=$1", [user]);
  if (old.length > 200 || !(await checkPass(old, u.pass_hash))) throw new Oops("Das alte Passwort stimmt nicht.");
  credentials("ok", next);
  await d.q("update users set pass_hash=$1 where id=$2", [await hashPass(next), user]);
}
/** Der Name ist auch der Anmeldename. */
export async function changeName(d: Db, me: User, name: string, now = new Date()) {
  const n = nameOk(name);
  await d.tx(async (q) => {
    const [old] = await q<{ name: string }>("select name from users where id=$1 for update", [me.id]);
    if (old.name === n) throw new Oops("So heißt du schon.");
    if ((await q("select 1 from users where name_key=$1 and id<>$2", [n.toLowerCase(), me.id])).length) throw new Oops("Diesen Namen gibt es schon.");
    await q("update users set name=$1, name_key=$2 where id=$3", [n, n.toLowerCase(), me.id]);
    await event(q, "name", me.id, `hieß vorher ${old.name}`, now);
  });
  return n;
}
export async function renameCrew(d: Db, me: User, name: string) {
  if (!me.is_admin) throw new Oops("Das darf nur ein Admin.");
  const n = clean(name, 30);
  if (n.length < 2) throw new Oops("Der Name braucht mindestens 2 Zeichen.");
  await d.q("update crew set name=$1", [n]);
}
export async function resetPassword(d: Db, me: User, target: number) {
  if (!me.is_admin) throw new Oops("Das darf nur ein Admin.");
  const pass = code();
  const r = await d.q<{ name: string }>("update users set pass_hash=$1 where id=$2 returning name", [await hashPass(pass), target]);
  if (!r.length) throw new Oops("Diese Person gibt es nicht.");
  await d.q("delete from sessions where user_id=$1", [target]);
  return { name: r[0].name, pass };
}
export async function renewInvite(d: Db, me: User) {
  if (!me.is_admin) throw new Oops("Das darf nur ein Admin.");
  await d.q("update crew set invite_code=$1", [code()]);
}
/** Gilt für alle Wochen, die ab jetzt verpasst werden. Bestehende Schulden bleiben. */
export async function setPotAmount(d: Db, me: User, amount: number) {
  if (!me.is_admin) throw new Oops("Das darf nur ein Admin.");
  if (!Number.isInteger(amount) || amount < 1 || amount > 500) throw new Oops("Wähle einen ganzen Betrag von 1 bis 500 €.");
  await d.q("update crew set pot_amount=$1", [amount]);
}
export const potOf = (d: Db) => d.q<{ user_id: number; name: string; color: number; paid: number; open: number }>(
  `select u.id user_id,u.name,u.color, coalesce(sum(amount) filter(where settled_at is not null),0)::int paid,
    coalesce(sum(amount) filter(where settled_at is null),0)::int open
   from debts b join users u on u.id=b.user_id where amount is not null and waived_at is null group by u.id order by paid desc, u.name`);
export const members = (d: Db) => d.q<User>(`select ${USER} from users order by id`);

/* ---------- Ziele, Einsatz, Pause ---------- */

export async function addGoal(d: Db, me: User, f: { kind: string; title?: string; per_week: number; start_weight?: number; target_weight?: number }, now = new Date()) {
  const per = Math.trunc(f.per_week);
  if (!(per >= 1 && per <= 7)) throw new Oops("Wähle 1 bis 7 Mal pro Woche.");
  let title = clean(f.title, 40), start: number | null = null, target: number | null = null;
  if (f.kind === "gym") title = title || "Gym";
  else if (f.kind === "weight") {
    title = title || "Gewicht";
    start = weightOk(f.start_weight); target = weightOk(f.target_weight);
  } else if (f.kind === "custom") {
    if (title.length < 2) throw new Oops("Wie heißt dein Ziel?");
  } else throw new Oops("Wähle eine Art von Ziel.");
  const today = dayOf(now), week = weekOf(today);
  await d.tx(async (q) => {
    await q("select id from users where id=$1 for update", [me.id]);
    const [{ n }] = await q<{ n: number }>("select count(*)::int n from goals where user_id=$1 and end_week is null", [me.id]);
    if (n >= 5) throw new Oops("Fünf Ziele gleichzeitig reichen. Beende erst eins.");
    await q(`insert into goals(user_id,kind,title,per_week,start_weight,target_weight,start_week,warmup,created_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [me.id, f.kind, title, per, start, target, week, today !== week, now]);
    await event(q, "goal", me.id, `hat ein neues Ziel: ${title}, ${per}x pro Woche`, now);
  });
}
function weightOk(w: unknown) {
  const n = Number(w);
  if (!Number.isFinite(n) || n < 30 || n > 350) throw new Oops("Gib das Gewicht in kg an, z. B. 82,5.");
  return Math.round(n * 10) / 10;
}
export async function endGoal(d: Db, me: User, id: number, now = new Date()) {
  await d.tx(async (q) => {
    const [g] = await q<{ title: string }>("update goals set end_week=$1 where id=$2 and user_id=$3 and end_week is null returning title",
      [weekOf(dayOf(now)), id, me.id]);
    if (g) await event(q, "goal", me.id, `beendet das Ziel ${g.title} zum Ende der Woche`, now);
  });
}

export const goalsOf = (d: Db, user: number) => d.q<GoalRow>(`select ${GOAL} from goals where user_id=$1 order by id`, [user]);

export async function addStake(d: Db, me: User, text: string) {
  const t = clean(text, 100);
  if (t.length < 3) throw new Oops("Beschreib den Einsatz kurz.");
  const r = await d.q("insert into stakes(text,created_by) values($1,$2) on conflict do nothing returning id", [t, me.id]);
  if (!r.length) throw new Oops("Diesen Einsatz gibt es schon.");
}
export async function removeStake(d: Db, me: User, id: number) {
  const r = await d.q("delete from stakes s where id=$1 and created_by=$2 and not exists(select 1 from stake_choices where stake_id=s.id) returning id", [id, me.id]);
  if (!r.length) throw new Oops("Diesen Einsatz hat schon jemand gewählt.");
}
export const stakes = (d: Db) => d.q<{ id: number; text: string; created_by: number | null; used: boolean; is_pot: boolean }>(
  "select id,text,created_by,is_pot, exists(select 1 from stake_choices where stake_id=s.id) used from stakes s order by id");

/** Der erste Einsatz gilt sofort, ein Wechsel ab nächstem Montag: Sonntagabend umentscheiden geht nicht. */
export async function chooseStake(d: Db, me: User, stake: number, now = new Date()) {
  const week = weekOf(dayOf(now));
  await d.tx(async (q) => {
    const [s] = await q<{ text: string }>("select text from stakes where id=$1", [stake]);
    if (!s) throw new Oops("Diesen Einsatz gibt es nicht mehr.");
    const has = (await q("select 1 from stake_choices where user_id=$1 and from_week<=$2 limit 1", [me.id, week])).length > 0;
    await q(`insert into stake_choices values($1,$2,$3) on conflict(user_id,from_week) do update set stake_id=excluded.stake_id`,
      [me.id, has ? addDays(week, 7) : week, stake]);
    await event(q, "stake", me.id, `setzt ${has ? "ab Montag " : ""}ein: ${s.text}`, now);
  });
}
export async function stakeOf(d: Db, user: number, now = new Date()) {
  const week = weekOf(dayOf(now));
  const rows = await d.q<{ id: number; text: string; from_week: string }>(
    "select s.id, s.text, c.from_week::text from stake_choices c join stakes s on s.id=c.stake_id where user_id=$1 order by from_week desc limit 2", [user]);
  return { current: rows.find((r) => r.from_week <= week), next: rows.find((r) => r.from_week > week) };
}

export async function setPause(d: Db, me: User, which: "this" | "next", reason: string, on: boolean, now = new Date()) {
  const week = addDays(weekOf(dayOf(now)), which === "next" ? 7 : 0);
  if (!on) { await d.q("delete from pauses where user_id=$1 and week=$2", [me.id, week]); return; }
  const r = clean(reason, 60);
  if (r.length < 3) throw new Oops("Schreib kurz dazu, warum du pausierst.");
  await d.tx(async (q) => {
    const n = await q("insert into pauses values($1,$2,$3) on conflict do nothing returning week", [me.id, week, r]);
    if (n.length) await event(q, "pause", me.id, `pausiert ${which === "next" ? "nächste" : "diese"} Woche: ${r}`, now);
  });
}
export const pausesOf = (d: Db, user: number, from: string) =>
  d.q<{ week: string; reason: string }>("select week::text, reason from pauses where user_id=$1 and week>=$2 order by week", [user, from]);

/* ---------- Beweise ---------- */

export async function signOf(d: Db, day: string) {
  const [old] = await d.q<{ sign: string }>("select sign from signs where day=$1", [day]);
  if (old) return old.sign;
  const recent = new Set((await d.q<{ sign: string }>("select sign from signs order by day desc limit 7")).map((r) => r.sign));
  const pool = Object.keys(SIGNS).filter((s) => !recent.has(s));
  await d.q("insert into signs values($1,$2) on conflict do nothing", [day, pool[randomInt(pool.length)]]);
  return (await d.q<{ sign: string }>("select sign from signs where day=$1", [day]))[0].sign;
}

export function imageType(b: Buffer) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))) return "image/png";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function setAvatar(d: Db, me: User, photo: Buffer | null, now = new Date()) {
  if (!photo) { await d.q("delete from avatars where user_id=$1", [me.id]); return; }
  const mime = imageType(photo);
  if (!mime) throw new Oops("Das ist kein Bild.");
  if (photo.length > 1e6) throw new Oops("Das Bild ist zu groß.");
  await d.q(`insert into avatars values($1,$2,$3,$4) on conflict(user_id) do update set mime=excluded.mime, data=excluded.data,
    version=greatest(excluded.version, avatars.version+1)`, [me.id, mime, photo, Math.floor(+now / 1000)]);
}
export const avatarVersions = async (d: Db) =>
  new Map((await d.q<{ user_id: number; version: number }>("select user_id,version from avatars")).map((r) => [r.user_id, r.version]));
export const avatarOf = async (d: Db, user: number) =>
  (await d.q<{ mime: string; data: Uint8Array }>("select mime,data from avatars where user_id=$1", [user]))[0];

export const MAX_PHOTOS = 5;
export async function addProof(d: Db, me: User, f: { goal?: number; debt?: number; day: string; photo: Buffer | Buffer[]; note?: string; weight?: number }, now = new Date()) {
  const day = dayOf(now), week = weekOf(day);
  if (f.day !== day) throw new Oops("Seit Mitternacht gilt ein neues Handzeichen. Mach das Foto bitte nochmal.");
  const photos = [f.photo].flat().map((data) => ({ data, mime: imageType(data) }));
  if (!photos.length || photos.some((x) => !x.mime)) throw new Oops("Das Foto fehlt oder ist kein Bild.");
  if (photos.length > MAX_PHOTOS) throw new Oops(`Höchstens ${MAX_PHOTOS} Fotos pro Beweis.`);
  if (photos.some((x) => x.data.length > 3.5e6)) throw new Oops("Das Foto ist zu groß.");
  const sign = await signOf(d, day);
  return d.tx(async (q) => {
    let weight: number | null = null, what = "Einsatz eingelöst";
    if (f.goal) {
      const [g] = await q<GoalRow>(`select ${GOAL} from goals where id=$1 and user_id=$2 and (end_week is null or end_week>=$3)`, [f.goal, me.id, week]);
      if (!g) throw new Oops("Dieses Ziel läuft nicht mehr.");
      what = g.title;
      if (g.kind === "weight") weight = weightOk(f.weight);
    } else {
      const [b] = await q("select id from debts where id=$1 and user_id=$2 and settled_at is null and waived_at is null", [f.debt ?? 0, me.id]);
      if (!b) throw new Oops("Wähle aus, wofür der Beweis ist.");
    }
    const [p] = await q<{ id: number }>(
      `insert into proofs(user_id,goal_id,debt_id,day,week,sign,note,weight,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9)
       on conflict do nothing returning id`,
      [me.id, f.goal || null, f.goal ? null : f.debt, day, week, sign, clean(f.note, 200), weight, now]);
    if (!p) throw new Oops(f.goal ? "Für dieses Ziel hast du heute schon einen Beweis." : "Dein Beweis wartet schon auf die anderen.");
    for (const [i, x] of photos.entries()) await q("insert into photos(proof_id,pos,mime,data) values($1,$2,$3,$4)", [p.id, i, x.mime, x.data]);
    for (const u of await q<{ id: number }>("select id from users where id<>$1", [me.id]))
      await queue(q, u.id, { title: `${me.name} braucht deine Stimme`, body: `${what}: Gültig oder nicht?`, url: "/richten", tag: `proof-${p.id}` }, now);
    return p.id;
  });
}
export async function removeProof(d: Db, me: User, id: number) {
  const r = await d.q("delete from proofs where id=$1 and user_id=$2 and status='pending' returning id", [id, me.id]);
  if (!r.length) throw new Oops("Der Beweis ist schon entschieden.");
}

export async function decide(q: Q, id: number, status: "valid" | "invalid", at: Date) {
  const [p] = await q<{ debt_id: number | null; user_id: number }>(
    "update proofs set status=$1, decided_at=$2 where id=$3 and status='pending' returning debt_id, user_id", [status, at, id]);
  if (!p) return;
  await queue(q, p.user_id, status === "valid"
    ? { title: "Dein Beweis gilt 💪", body: "Die anderen haben entschieden.", url: `/b/${id}`, tag: `result-${id}` }
    : { title: "Dein Beweis ist ungültig", body: "Schau dir die Begründung an.", url: `/b/${id}`, tag: `result-${id}` }, at);
  if (p.debt_id && status === "valid") {
    const [b] = await q<{ text: string }>("update debts set settled_at=$1 where id=$2 returning text", [at, p.debt_id]);
    await event(q, "paid", p.user_id, `hat den Einsatz eingelöst: ${b.text}`, at);
  }
}

export async function vote(d: Db, me: User, id: number, ok: boolean, reason = "", now = new Date()) {
  const why = clean(reason, 120);
  if (!ok && why.length < 3) throw new Oops("Rot braucht eine kurze Begründung.");
  await expire(d, now);
  await d.tx(async (q) => {
    const [p] = await q<{ user_id: number; status: string }>("select user_id,status from proofs where id=$1 for update", [id]);
    if (!p) throw new Oops("Diesen Beweis gibt es nicht mehr.");
    if (p.user_id === me.id) throw new Oops("Über dich selbst kannst du nicht richten.");
    if (p.status !== "pending") throw new Oops("Der Beweis ist schon entschieden.");
    await q(`insert into votes values($1,$2,$3,$4,$5,$6) on conflict(proof_id,user_id) do update set ok=excluded.ok, reason=excluded.reason`,
      [id, me.id, ok, ok ? "" : why, weekOf(dayOf(now)), now]);
    const [c] = await q<{ w: number; r: number; m: number }>(
      `select count(*) filter(where ok)::int w, count(*) filter(where not ok)::int r, (select count(*)::int from users) m from votes where proof_id=$1`, [id]);
    const v = verdict(c.w, c.r, c.m);
    if (v !== "pending") await decide(q, id, v, now);
  });
}

/** Haben nach 48 Stunden nicht alle abgestimmt, zählen die Stimmen, die da sind. */
export async function expire(d: Db, now = new Date()) {
  const old = await d.q<{ id: number }>("select id from proofs where status='pending' and created_at<=$1", [new Date(+now - DECIDE_HOURS * 36e5)]);
  for (const { id } of old) await d.tx(async (q) => {
    const [p] = await q<{ created_at: Date }>("select created_at from proofs where id=$1 and status='pending' for update", [id]);
    if (!p) return;
    const [c] = await q<{ w: number; r: number }>("select count(*) filter(where ok)::int w, count(*) filter(where not ok)::int r from votes where proof_id=$1", [id]);
    await decide(q, id, majority(c.w, c.r), new Date(+new Date(p.created_at) + DECIDE_HOURS * 36e5));
  });
}

export async function comment(d: Db, me: User, proof: number, text: string, now = new Date()) {
  const t = clean(text, 300);
  if (!t) throw new Oops("Schreib erst etwas.");
  const r = await d.q("insert into comments(proof_id,user_id,text,created_at) select id,$2::int,$3::text,$4::timestamptz from proofs where id=$1 returning id", [proof, me.id, t, now]);
  if (!r.length) throw new Oops("Diesen Beweis gibt es nicht mehr.");
}
export const REACTIONS = ["💪", "🔥", "😂", "👑"];
export async function react(d: Db, me: User, proof: number, emoji: string) {
  if (!REACTIONS.includes(emoji)) return;
  const gone = await d.q("delete from reactions where proof_id=$1 and user_id=$2 and emoji=$3 returning 1 x", [proof, me.id, emoji]);
  if (!gone.length) await d.q("insert into reactions select id,$2::int,$3::text from proofs where id=$1 on conflict do nothing", [proof, me.id, emoji]);
}

/* ---------- Benachrichtigungen und Anstupsen ---------- */

export async function savePush(d: Db, me: User, token: string, s: Sub) {
  if (!knownService(s.endpoint) || s.endpoint.length > 1000 || !/^[\w-]{80,100}$/.test(s.p256dh) || !/^[\w-]{16,40}$/.test(s.auth))
    throw new Oops("Dieser Browser wird für Benachrichtigungen nicht unterstützt.");
  await d.q(`insert into push_subs(endpoint,user_id,session,p256dh,auth) values($1,$2,$3,$4,$5)
    on conflict(endpoint) do update set user_id=excluded.user_id, session=excluded.session, p256dh=excluded.p256dh, auth=excluded.auth`,
    [s.endpoint, me.id, sha(token), s.p256dh, s.auth]);
}
export const dropPush = (d: Db, me: User, endpoint: string) => d.q("delete from push_subs where endpoint=$1 and user_id=$2", [endpoint, me.id]);
export const testPush = (d: Db, me: User, now = new Date()) =>
  queue(d.q, me.id, { title: "Es klappt 🎉", body: "So sehen eure Benachrichtigungen aus.", url: "/ich", tag: "test" }, now);

const names = (list: string[]) => list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} und ${list[list.length - 1]}`;

const NUDGES_PER_HOUR = 5;
const NUDGE_TEXT = 100;
/** Höchstens fünfmal pro Stunde und Person. Ohne Beweis: ans Wochenziel erinnern, mit Beweis: alle, deren Stimme fehlt. */
export async function nudge(d: Db, me: User, o: { user?: number; proof?: number; text?: string }, now = new Date()) {
  const day = dayOf(now);
  let to: { id: number; name: string }[], kind = "goal", m: Message;
  if (o.proof) {
    kind = "vote";
    to = await d.q(`select u.id,u.name from users u join proofs p on p.id=$1 and p.user_id=$2 and p.status='pending'
      where u.id<>p.user_id and not exists(select 1 from votes v where v.proof_id=p.id and v.user_id=u.id) order by u.id`, [o.proof, me.id]);
    if (!to.length) throw new Oops("Hier fehlt keine Stimme mehr.");
    m = { title: `${me.name} wartet auf deine Stimme`, body: "Kurz ansehen und abstimmen.", url: "/richten", tag: `nudge-vote-${me.id}` };
  } else {
    to = await d.q("select id,name from users where id=$1 and id<>$2", [o.user ?? 0, me.id]);
    if (!to.length) throw new Oops("Diese Person gibt es nicht.");
    m = { title: `${me.name} stupst dich an 👉`, body: "Dein Wochenziel wartet. Los geht’s!", url: "/beweis", tag: `nudge-${me.id}` };
  }
  const text = clean(o.text, NUDGE_TEXT);
  if (text) m = { ...m, body: text };
  const done = await d.tx(async (q) => {
    const hit: string[] = [];
    await q("select id from users where id=$1 for update", [me.id]);
    for (const u of to) {
      const [{ n }] = await q<{ n: number }>("select count(*)::int n from nudges where from_user=$1 and to_user=$2 and at>$3", [me.id, u.id, new Date(+now - 36e5)]);
      if (n < NUDGES_PER_HOUR) {
        await q("insert into nudges(from_user,to_user,day,kind,at,text) values($1,$2,$3,$4,$5,$6)", [me.id, u.id, day, kind, now, text]);
        hit.push(u.name); await queue(q, u.id, m, now); }
    }
    return hit;
  });
  if (!done.length) throw new Oops(`Du hast ${names(to.map((u) => u.name))} in der letzten Stunde schon ${NUDGES_PER_HOUR}x angestupst.`);
  return `${names(done)} angestupst.`;
}
/** Wer mich heute angestupst hat. So sieht man es auch ohne Benachrichtigungen. */
export const nudgedBy = async (d: Db, me: number, now = new Date()) =>
  names((await d.q<{ name: string; n: number }>("select u.name, count(*)::int n from nudges x join users u on u.id=x.from_user where to_user=$1 and day=$2 and kind='goal' group by u.id order by u.id", [me, dayOf(now)]))
    .map((r) => (r.n > 1 ? `${r.name} (${r.n}x)` : r.name)));

/** Die letzten eigenen Texte von heute. */
export const nudgeTexts = (d: Db, me: number, now = new Date()) => d.q<{ name: string; text: string; kind: string }>(
  "select u.name, x.text, x.kind from nudges x join users u on u.id=x.from_user where to_user=$1 and day=$2 and x.text<>'' order by x.at desc limit 3", [me, dayOf(now)]);

/** Sonntags ab 9 Uhr, genau einmal: an alle, denen noch etwas fehlt. */
export async function remind(d: Db, now = new Date()) {
  const day = dayOf(now);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (addDays(weekOf(day), 6) !== day || hour < 9) return;
  const all = await standings(d, now);
  await d.tx(async (q) => {
    if (!(await q("insert into reminders values($1) on conflict do nothing returning day", [day])).length) return;
    for (const s of all) {
      if (s.paused || s.full) continue;
      const open = s.goals.filter((g) => g.counts && g.goal.per_week > g.valid + g.pending).map((g) => g.goal.title);
      if (open.length) await queue(q, s.user.id, { title: "Letzter Tag der Woche", body: `Noch offen: ${names(open)}.`, url: "/beweis", tag: "sunday" }, now);
    }
  });
}

/* ---------- Wochenabschluss ---------- */

const counts = (rows: { goal_id: number; status: string; n: number }[], status: string) =>
  new Map(rows.filter((r) => r.status === status).map((r) => [r.goal_id, r.n]));

async function tally(q: Q, user: number, week: string) {
  const rows = await q<{ goal_id: number; status: string; n: number }>(
    "select goal_id,status,count(*)::int n from proofs where user_id=$1 and week=$2 and goal_id is not null and not archived group by goal_id,status", [user, week]);
  return { valid: counts(rows, "valid"), pending: counts(rows, "pending") };
}

/** Erste Woche, die zählt: Beitritt oder letztes Zurücksetzen. */
const firstWeek = (u: { created_at: Date; start_day: string | null }) => {
  const joined = weekOf(dayOf(new Date(u.created_at)));
  return u.start_day && u.start_day > joined ? weekOf(u.start_day) : joined;
};

/** Wertet vergangene Wochen. Läuft bei jedem Seitenaufruf und macht nichts doppelt. */
export async function settle(d: Db, now = new Date()) {
  await expire(d, now);
  const current = weekOf(dayOf(now));
  const open = await d.q<{ id: number; created_at: Date; start_day: string | null; last: string | null }>(
    `select u.id, u.created_at, u.start_day::text, max(r.week)::text last from users u left join week_results r on r.user_id=u.id
     group by u.id having max(r.week) is null or max(r.week) < $1::date - 7`, [current]);
  for (const u of open) {
    if (!u.last && firstWeek(u) === current) continue;
    await d.tx((q) => settleUser(q, u.id, current, now));
  }
}

async function settleUser(q: Q, user: number, current: string, now: Date) {
  const [u] = await q<{ created_at: Date; start_day: string | null }>("select created_at, start_day::text from users where id=$1 for update", [user]);
  const goals = await q<GoalRow>(`select ${GOAL} from goals where user_id=$1`, [user]);
  const [last] = await q<{ week: string; streak: number }>("select week::text, streak from week_results where user_id=$1 order by week desc limit 1", [user]);
  let week = last ? addDays(last.week, 7) : firstWeek(u);
  let streak = last?.streak ?? 0;
  for (; week < current; week = addDays(week, 7)) {
    const { goals: counted, warmup } = countedGoals(goals, week);
    const t = await tally(q, user, week);
    if (counted.some((g) => t.pending.get(g.id))) return; // erst wenn alles entschieden ist
    const s = score(counted, t.valid);
    const paused = (await q("select 1 from pauses where user_id=$1 and week=$2", [user, week])).length > 0;
    const joker = await q("select 1 from week_results where user_id=$1 and status='joker' and to_char(week,'YYYY-MM')=$2", [user, week.slice(0, 7)]);
    const end = closeWeek({ ...s, warmup, paused, jokerFree: !joker.length, streak });
    streak = end.streak;
    const points = s.base + (end.status === "done" ? streakBonus(streak) : 0);
    await q("insert into week_results values($1,$2,$3,$4,$5,$6,$7)", [user, week, end.status, s.done, s.total, points, streak]);
    if (end.status === "missed") {
      const [st] = await q<{ text: string; is_pot: boolean; amount: number }>(
        "select s.text, s.is_pot, (select pot_amount from crew) amount from stake_choices c join stakes s on s.id=c.stake_id where user_id=$1 and from_week<=$2 order by from_week desc limit 1", [user, week]);
      const text = st?.is_pot ? `${st.amount} € in den Griechenland-Pott` : st?.text ?? "Kein Einsatz gewählt: Die Gruppe entscheidet";
      await q("insert into debts(user_id,week,text,amount) values($1,$2,$3,$4) on conflict do nothing", [user, week, text, st?.is_pot ? st.amount : null]);
      await event(q, "missed", user, `hat die Woche verpasst (${s.done} von ${s.total}). Einsatz: ${text}`, now, week);
    } else if (end.status === "joker") {
      await event(q, "joker", user, `hat die Woche verpasst (${s.done} von ${s.total}) und setzt den Joker des Monats ein`, now, week);
    } else if (end.status === "done") {
      await event(q, "done", user, `hat die Woche geschafft: ${points} Punkte${streak > 1 ? `, ${streak} Wochen in Folge` : ""}`, now, week);
    }
  }
}

/* ---------- Ansichten ---------- */

export interface Standing {
  user: User; week: number; total: number; streak: number; done: number; pending: number; target: number;
  warmup: boolean; paused: boolean; full: boolean; judged: number; open: string | null;
  goals: { goal: GoalRow; valid: number; pending: number; counts: boolean }[];
}

export async function standings(d: Db, now = new Date()): Promise<Standing[]> {
  await settle(d, now);
  const current = weekOf(dayOf(now)), prev = addDays(current, -7);
  const [users, goals, tallies, results, judged, pauses, starts] = await Promise.all([
    members(d),
    d.q<GoalRow>(`select ${GOAL} from goals order by id`),
    d.q<{ user_id: number; week: string; goal_id: number; status: string; n: number }>(
      `select user_id,week::text,goal_id,status,count(*)::int n from proofs p where goal_id is not null and not archived
       and not exists(select 1 from week_results r where r.user_id=p.user_id and r.week=p.week) group by 1,2,3,4`),
    d.q<{ user_id: number; points: number; last: string }>("select user_id,sum(points)::int points,max(week)::text last from week_results group by 1"),
    d.q<{ user_id: number; week: string; n: number }>("select user_id,week::text,count(*)::int n from votes where not archived group by 1,2"),
    d.q<{ user_id: number }>("select user_id from pauses where week=$1", [current]),
    d.q<{ id: number; start_day: string | null }>("select id,start_day::text from users"),
  ]);
  const streaks = await d.q<{ user_id: number; streak: number }>("select distinct on(user_id) user_id,streak from week_results order by user_id,week desc");
  return users.map((user) => {
    const mine = goals.filter((g) => g.user_id === user.id);
    const jw = judged.filter((j) => j.user_id === user.id).map((j) => ({ week: j.week, p: Math.min(JUDGE_MAX, j.n * JUDGE_POINTS) }));
    const res = results.find((r) => r.user_id === user.id);
    const streak = streaks.find((s) => s.user_id === user.id)?.streak ?? 0;
    const live = (week: string) => {
      const c = countedGoals(mine, week);
      const rows = tallies.filter((t) => t.user_id === user.id && t.week === week);
      const valid = counts(rows, "valid"), pending = counts(rows, "pending");
      return { c, valid, pending, s: score(c.goals, valid) };
    };
    const now_ = live(current);
    // Wochen, die noch auf Entscheidungen warten, zählen vorläufig ohne Bonus.
    let waiting = 0, open: string | null = null;
    let w = res ? addDays(res.last, 7) : firstWeek({ created_at: user.created_at, start_day: starts.find((x) => x.id === user.id)?.start_day ?? null });
    for (; w < current; w = addDays(w, 7)) { waiting += live(w).s.base; if (w === prev) open = w; }
    const judge = jw.find((j) => j.week === current)?.p ?? 0;
    const week = now_.s.base + (now_.s.full && !open ? streakBonus(streak + 1) : 0) + judge;
    return {
      user, week, streak: streak + (now_.s.full && !open ? 1 : 0), judged: judge, open,
      total: (res?.points ?? 0) + waiting + jw.reduce((s, j) => s + j.p, 0) - judge + week,
      done: now_.s.done, target: now_.s.total, full: now_.s.full, warmup: now_.c.warmup,
      pending: now_.c.goals.reduce((s, g) => s + Math.min(now_.pending.get(g.id) ?? 0, Math.max(0, g.per_week - (now_.valid.get(g.id) ?? 0))), 0),
      paused: pauses.some((p) => p.user_id === user.id),
      goals: mine.filter((g) => !g.end_week || g.end_week >= current).map((goal) => ({
        goal, valid: now_.valid.get(goal.id) ?? 0, pending: now_.pending.get(goal.id) ?? 0, counts: now_.c.goals.includes(goal),
      })),
    };
  });
}

export interface Proof {
  id: number; user_id: number; goal_id: number | null; day: string; name: string; color: number; title: string; kind: string; debt: boolean; sign: string; note: string;
  weight: number | null; delta: number | null; status: "pending" | "valid" | "invalid"; created_at: Date;
  votes: { user_id: number; name: string; ok: boolean; reason: string }[];
  photos: number; archived: boolean;
  /** Wer noch abstimmen muss. */
  missing: string[];
  comments: { id: number; name: string; color: number; text: string; created_at: Date }[];
  reactions: { emoji: string; user_id: number; name: string }[];
}

async function hydrate(d: Db, where: string, params: unknown[]): Promise<Proof[]> {
  const rows = await d.q<Proof>(
    `select p.id,p.user_id,p.goal_id,p.day::text,u.name,u.color,coalesce(g.title,b.text) title,coalesce(g.kind,'debt') kind,p.debt_id is not null debt,
      p.sign,p.note,p.weight,p.weight-g.start_weight delta,p.status,p.created_at,p.archived,(select count(*)::int from photos f where f.proof_id=p.id) photos
     from proofs p join users u on u.id=p.user_id left join goals g on g.id=p.goal_id left join debts b on b.id=p.debt_id ${where}`, params);
  if (!rows.length) return [];
  // IDs stammen aus der Datenbank (Ganzzahlen).
  const ids = rows.map((r) => Number(r.id)).join(",");
  const [users, votes, comments, reactions] = await Promise.all([
    d.q<{ id: number; name: string }>("select id,name from users order by id"),
    d.q(`select v.proof_id,v.user_id,u.name,v.ok,v.reason from votes v join users u on u.id=v.user_id where proof_id in (${ids}) order by v.created_at`),
    d.q(`select c.id,c.proof_id,u.name,u.color,c.text,c.created_at from comments c join users u on u.id=c.user_id where proof_id in (${ids}) order by c.id`),
    d.q(`select r.proof_id,r.emoji,r.user_id,u.name from reactions r join users u on u.id=r.user_id where proof_id in (${ids})`),
  ]);
  const of = (list: any[], id: number) => list.filter((x) => x.proof_id === id);
  return rows.map((r) => ({ ...r, created_at: new Date(r.created_at), votes: of(votes, r.id),
    missing: r.status === "pending" ? users.filter((u) => u.id !== r.user_id && !votes.some((v) => v.proof_id === r.id && v.user_id === u.id)).map((u) => u.name) : [],
    comments: of(comments, r.id), reactions: of(reactions, r.id) }));
}
export const recentProofs = (d: Db, limit: number) => hydrate(d, "order by p.created_at desc limit $1", [limit]);
export const proofById = async (d: Db, id: number) => (await hydrate(d, "where p.id=$1", [id]))[0];
export const proofsOf = (d: Db, user: number, limit: number) => hydrate(d, "where p.user_id=$1 order by p.created_at desc limit $2", [user, limit]);
/** Was ich noch bewerten muss, das Älteste zuerst. */
export const queueFor = (d: Db, me: number) => hydrate(d,
  "where p.status='pending' and p.user_id<>$1 and not exists(select 1 from votes v where v.proof_id=p.id and v.user_id=$1) order by p.created_at", [me]);

/** Meine letzten Urteile, damit man sieht, was daraus wurde. */
export const judgedBy = (d: Db, me: number) => hydrate(d,
  "join votes mv on mv.proof_id=p.id and mv.user_id=$1 order by mv.created_at desc limit 10", [me]);

export const recentEvents = (d: Db, limit: number) => d.q<{ id: number; kind: string; user_id: number; name: string; color: number; text: string; created_at: Date }>(
  "select e.id,e.kind,e.user_id,u.name,u.color,e.text,e.created_at from events e join users u on u.id=e.user_id order by e.created_at desc, e.id desc limit $1", [limit]);

export const openDebts = (d: Db) => d.q<{ id: number; user_id: number; name: string; color: number; text: string; week: string; waiting: boolean }>(
  `select b.id,b.user_id,u.name,u.color,b.text,b.week::text, exists(select 1 from proofs p where p.debt_id=b.id and p.status='pending') waiting
   from debts b join users u on u.id=b.user_id where settled_at is null and waived_at is null order by b.week`);

/** Freies Wiegen, unabhängig von Zielen und Punkten. Pro Tag gilt der letzte Wert. */
export async function addWeight(d: Db, me: User, kg: number, now = new Date()) {
  await d.q("insert into weights values($1,$2,$3) on conflict(user_id,day) do update set kg=excluded.kg", [me.id, dayOf(now), weightOk(kg)]);
}
export const removeWeight = (d: Db, me: User, day: string) => d.q("delete from weights where user_id=$1 and day::text=$2", [me.id, day]);
/** Alle Werte: selbst eingetragene und die aus Beweisen. Am selben Tag gewinnt der selbst eingetragene. */
export const weightLog = (d: Db, user: number) => d.q<{ day: string; kg: number; own: boolean }>(
  `select distinct on (day) day::text, kg, own from (
     select day, kg, true own from weights where user_id=$1
     union all select day, weight, false from proofs where user_id=$1 and weight is not null and status<>'invalid') x
   order by day, own desc`, [user]);
export const historyOf = (d: Db, user: number) => d.q<{ week: string; status: WeekStatus; done: number; total: number; points: number }>(
  "select week::text,status,done,total,points from week_results where user_id=$1 order by week desc limit 12", [user]);
export async function jokerFree(d: Db, user: number, now = new Date()) {
  const month = weekOf(dayOf(now)).slice(0, 7);
  return !(await d.q("select 1 from week_results where user_id=$1 and status='joker' and to_char(week,'YYYY-MM')=$2", [user, month])).length;
}
export async function photoOf(d: Db, id: number, pos = 0) {
  return (await d.q<{ mime: string; data: Uint8Array }>("select mime,data from photos where proof_id=$1 and pos=$2", [id, pos]))[0];
}
