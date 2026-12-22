import { test, after, describe } from "node:test";
import assert from "node:assert/strict";
import { openLocal, openRemote, type Db } from "../lib/db.ts";
import * as adm from "../lib/admin.ts";
import * as g from "../lib/game.ts";
import * as fun from "../lib/posts.ts";
import { flush, knownService, pushKeys } from "../lib/push.ts";
import { dayOf, weekOf, addDays, daysUntil, TRIP_DAY } from "../lib/time.ts";

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const at = (day: string, h = 12) => new Date(`${day}T${String(h).padStart(2, "0")}:00:00Z`);
const W1 = "2027-01-04"; // Montag
const open: (() => Promise<void>)[] = [];
after(async () => { for (const c of open) await c(); });

async function local() { const d = await openLocal(); open.push(d.close); return d; }
async function crew(d: Db, n: number, day = W1) {
  const now = at(day);
  const us = [await g.createCrew(d, "Test", "Anna", "passwort1", now)];
  const code = (await g.getCrew(d)).invite_code;
  for (const name of ["Ben", "Cem", "Dora"].slice(0, n - 1)) us.push(await g.joinCrew(d, code, name, "passwort1", now));
  return us;
}
async function proof(d: Db, u: g.User, goal: number, day: string, judges: g.User[] = [], weight?: number) {
  const id = await g.addProof(d, u, { goal, day, photo: JPG, weight }, at(day));
  for (const j of judges) await g.vote(d, j, id, true, "", at(day, 13));
  return id;
}
const status = async (d: Db, id: number) => (await g.proofById(d, id)).status;
const of = async (d: Db, u: g.User, now: Date) => (await g.standings(d, now)).find((s) => s.user.id === u.id)!;

describe("Zeit", () => {
  test("Tag und Woche in deutscher Zeit", () => {
    assert.equal(dayOf(new Date("2027-01-03T23:30:00Z")), "2027-01-04");
    assert.equal(weekOf("2027-01-10"), W1);
    assert.equal(weekOf(W1), W1);
    assert.equal(addDays("2027-03-28", 1), "2027-03-29");
    assert.equal(daysUntil(TRIP_DAY, "2026-12-21"), 216);
    assert.equal(daysUntil(TRIP_DAY, "2027-07-25"), 0);
  });
});

describe("Konto", () => {
  test("Einladung, Login, Sperre, Zurücksetzen", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await assert.rejects(g.createCrew(d, "Zwei", "Eve", "passwort1"), /gibt es schon/);
    await assert.rejects(g.joinCrew(d, "falsch", "Eve", "passwort1"), /nicht mehr gültig/);
    await assert.rejects(g.joinCrew(d, (await g.getCrew(d)).invite_code, "anna", "passwort1"), /Namen gibt es/);
    assert.equal((await g.login(d, " ANNA ", "passwort1")).id, a.id);
    const t = await g.openSession(d, b.id);
    assert.equal((await g.userBySession(d, t))?.name, "Ben");
    await assert.rejects(g.resetPassword(d, b, a.id), /nur ein Admin/);
    const { pass } = await g.resetPassword(d, a, b.id);
    assert.equal(await g.userBySession(d, t), undefined);
    await g.login(d, "Ben", pass);
    for (let i = 0; i < 10; i++) await assert.rejects(g.login(d, "Ben", "falschfalsch"), /stimmt nicht/);
    await assert.rejects(g.login(d, "Ben", pass), /Zu viele/);
  });
});

describe("Registrierung", () => {
  test("offen mit Name und Passwort, schließbar, Entfernen löscht alles", async () => {
    const d = await local();
    await assert.rejects(g.register(d, "Eve", "passwort1"), /geschlossen/);
    const [a, b] = await crew(d, 2);
    const c = await g.register(d, "Cem", "passwort1", at(W1));
    await assert.rejects(g.register(d, "cem", "passwort1"), /Namen gibt es/);
    await assert.rejects(g.register(d, "Dora", "kurz"), /8 Zeichen/);
    await g.addGoal(d, c, { kind: "gym", per_week: 1 }, at(W1));
    const p = await proof(d, c, (await g.goalsOf(d, c.id))[0].id, W1, [b]);
    assert.equal((await g.judgedBy(d, b.id))[0].id, p);
    await assert.rejects(g.removeMember(d, b, c.id), /nur ein Admin/);
    await assert.rejects(g.removeMember(d, a, a.id), /selbst/);
    await g.removeMember(d, a, c.id);
    assert.equal(await g.proofById(d, p), undefined);
    await g.setSignup(d, a, false);
    await assert.rejects(g.register(d, "Dora", "passwort1"), /geschlossen/);
  });
});

test("Namen ändern: neuer Anmeldename, keine Doppelten", async () => {
  const d = await local();
  const [a, b] = await crew(d, 2);
  const t = await g.openSession(d, b.id);
  await assert.rejects(g.changeName(d, b, "ANNA"), /gibt es schon/);
  await assert.rejects(g.changeName(d, b, "x"), /2 Zeichen/);
  await assert.rejects(g.changeName(d, b, " Ben "), /heißt du schon/);
  await g.changeName(d, b, "ben");
  await g.changeName(d, b, "Benni");
  assert.equal((await g.userBySession(d, t))?.name, "Benni");
  assert.equal((await g.login(d, "benni", "passwort1")).id, b.id);
  await assert.rejects(g.login(d, "Ben", "passwort1"), /stimmt nicht/);
  await assert.rejects(g.renameCrew(d, b, "Neu"), /nur ein Admin/);
  await g.renameCrew(d, a, "Neu");
  assert.equal((await g.getCrew(d)).name, "Neu");
});

test("Gewichtstracker: frei eintragen, mit Beweisen zusammengeführt", async () => {
  const d = await local();
  const [a, b] = await crew(d, 2);
  await g.addWeight(d, a, 90.04, at(W1));
  await g.addWeight(d, a, 89.6, at(W1, 18));
  await assert.rejects(g.addWeight(d, a, NaN, at(W1)), /kg/);
  await assert.rejects(g.addWeight(d, a, 5, at(W1)), /kg/);
  await g.addGoal(d, a, { kind: "weight", per_week: 2, start_weight: 90, target_weight: 80 }, at(W1));
  const [goal] = await g.goalsOf(d, a.id);
  await proof(d, a, goal.id, W1, [], 95);
  const p = await proof(d, a, goal.id, addDays(W1, 1), [], 89);
  assert.deepEqual((await g.weightLog(d, a.id)).map((r) => [r.day, r.kg, r.own]), [[W1, 89.6, true], [addDays(W1, 1), 89, false]]);
  await g.vote(d, b, p, false, "Kein Zeichen", at(addDays(W1, 1)));
  await g.removeWeight(d, b, W1);
  assert.equal((await g.weightLog(d, a.id)).length, 1);
  await g.removeWeight(d, a, W1);
  assert.deepEqual((await g.weightLog(d, a.id)).map((r) => r.kg), [95]);
  assert.equal((await g.weightLog(d, b.id)).length, 0);
});

test("Mehrere Fotos: Reihenfolge und Grenzen", async () => {
  const d = await local();
  const [a] = await crew(d, 2);
  await g.addGoal(d, a, { kind: "gym", per_week: 3 }, at(W1));
  const goal = (await g.goalsOf(d, a.id))[0].id;
  const pic = (n: number) => Buffer.concat([JPG, Buffer.from([n])]);
  await assert.rejects(g.addProof(d, a, { goal, day: W1, photo: [1, 2, 3, 4, 5, 6].map(pic) }, at(W1)), /Höchstens 5/);
  await assert.rejects(g.addProof(d, a, { goal, day: W1, photo: [] }, at(W1)), /fehlt/);
  await assert.rejects(g.addProof(d, a, { goal, day: W1, photo: [pic(1), Buffer.from("nein")] }, at(W1)), /kein Bild/);
  const p = await g.addProof(d, a, { goal, day: W1, photo: [pic(1), pic(2), pic(3)] }, at(W1));
  assert.equal((await g.proofById(d, p)).photos, 3);
  for (const n of [0, 1, 2]) assert.equal(Buffer.from((await g.photoOf(d, p, n)).data).at(-1), n + 1);
  assert.equal(await g.photoOf(d, p, 3), undefined);
});

test("Spaß-Posts: keine Punkte, keine Nachricht, löschen nur selbst oder als Admin", async () => {
  const d = await local();
  const [a, b, c] = await crew(d, 3);
  await assert.rejects(fun.addPost(d, b, { text: "  \n ", photos: [] }, at(W1)), /Schreib etwas/);
  await assert.rejects(fun.addPost(d, b, { photos: Array(6).fill(JPG) }, at(W1)), /Höchstens 5/);
  await assert.rejects(fun.addPost(d, b, { photos: [Buffer.from("nein")] }, at(W1)), /kein Bild/);
  const p = await fun.addPost(d, b, { text: "Zeile 1\r\n\n\n\nZeile   2 ", photos: [JPG, JPG] }, at(W1));
  const q = await fun.addPost(d, b, { text: "nur Text", photos: [] }, at(W1, 14));
  await fun.commentPost(d, c, p, "haha", at(W1)); await fun.reactPost(d, c, p, "😂"); await fun.reactPost(d, a, p, "😂"); await fun.reactPost(d, a, p, "😂");
  const got = await fun.postById(d, p);
  assert.deepEqual([got.text, got.photos, got.comments.length, got.reactions.length], ["Zeile 1\n\nZeile 2", 2, 1, 1]);
  assert.deepEqual((await fun.recentPosts(d, 10)).map((x) => x.id), [q, p]);
  assert.ok(await fun.postPhoto(d, p, 1)); assert.equal(await fun.postPhoto(d, p, 2), undefined);
  assert.equal((await d.q("select 1 from outbox")).length, 0);
  assert.deepEqual((await g.standings(d, at(W1))).map((s) => s.total), [0, 0, 0]);
  await assert.rejects(fun.removePost(d, c, p), /nicht dein/);
  await fun.removePost(d, b, q); assert.equal((await g.recentEvents(d, 20)).filter((e) => e.kind === "admin").length, 0);
  await fun.removePost(d, a, p); assert.equal((await g.recentEvents(d, 20)).filter((e) => e.kind === "admin").length, 1);
  assert.equal((await d.q("select 1 from post_photos union all select 1 from post_comments")).length, 0);
  await assert.rejects(fun.commentPost(d, c, p, "x"), /nicht mehr/);
});

describe("Admin", () => {
  test("Beweis überstimmen wertet vergangene Wochen neu", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, b, { kind: "gym", per_week: 1 }, at(W1));
    const [goal] = await g.goalsOf(d, b.id);
    const p1 = await proof(d, b, goal.id, W1, [a]);
    const p2 = await proof(d, b, goal.id, addDays(W1, 7));
    await g.vote(d, a, p2, false, "Kein Zeichen", at(addDays(W1, 7)));
    const now = at(addDays(W1, 21));
    const hist = async () => { await g.settle(d, now); return (await g.historyOf(d, b.id)).map((x) => x.status).reverse(); };
    assert.deepEqual(await hist(), ["done", "joker", "missed"]);
    await assert.rejects(adm.changeProof(d, b, p2, "valid", now), /nur ein Admin/);
    await adm.changeProof(d, a, p2, "valid", now);
    assert.deepEqual(await hist(), ["done", "done", "joker"]);
    assert.equal((await g.openDebts(d)).length, 0);
    await adm.changeProof(d, a, p1, "delete", now);
    assert.deepEqual(await hist(), ["joker", "done", "missed"]);
    assert.equal((await g.openDebts(d)).length, 1);
    await adm.changeProof(d, a, p2, "pending", now);
    assert.equal(await status(d, p2), "pending");
    assert.equal((await g.queueFor(d, a.id)).length, 1);
    await g.vote(d, a, p2, true, "", now);
    assert.deepEqual(await hist(), ["joker", "done", "missed"]);
    assert.equal((await g.recentEvents(d, 50)).filter((e) => e.kind === "missed").length, 1);
  });
  test("ungültig gemachter Beweis kommt nicht neben einem neuen zurück", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, b, { kind: "gym", per_week: 2 }, at(W1));
    const [goal] = await g.goalsOf(d, b.id);
    const p = await proof(d, b, goal.id, W1, [a]);
    await adm.changeProof(d, a, p, "invalid", at(W1));
    await proof(d, b, goal.id, W1);
    await assert.rejects(adm.changeProof(d, a, p, "valid", at(W1)), /neueren Beweis/);
    assert.equal(await status(d, p), "invalid");
  });
  test("Punkte zurücksetzen: null, Fotos bleiben, kein Einsatz, heute neuer Beweis möglich", async () => {
    const d = await local();
    const [a, b, c] = await crew(d, 3);
    for (const u of [a, b]) await g.addGoal(d, u, { kind: "gym", per_week: 2 }, at(W1));
    const [goal] = await g.goalsOf(d, b.id);
    await proof(d, b, goal.id, W1, [a, c]);
    const day = addDays(W1, 16), now = at(day);
    await proof(d, b, goal.id, day, [a, c]);
    await g.settle(d, now);
    await adm.resetPoints(d, a, b.id, now);
    let s = await of(d, b, now);
    assert.deepEqual([s.total, s.week, s.streak, s.done], [0, 0, 0, 0]);
    assert.ok((await of(d, c, now)).total > 0, "andere behalten ihre Richterpunkte");
    assert.equal((await g.proofsOf(d, b.id, 10)).length, 2);
    await proof(d, b, goal.id, day, [a, c]);
    s = await of(d, b, now);
    assert.equal(s.total, 50);
    await g.settle(d, at(addDays(W1, 21)));
    assert.deepEqual((await g.historyOf(d, b.id)).map((x) => x.status), ["warmup"]);
    await adm.resetPoints(d, a, "all", at(addDays(W1, 21)));
    assert.deepEqual((await g.standings(d, at(addDays(W1, 21)))).map((x) => x.total), [0, 0, 0]);
  });
  test("Einsatz erlassen, Pott leeren, Admin-Rechte", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, b, { kind: "gym", per_week: 1 }, at(W1));
    await g.chooseStake(d, b, (await g.stakes(d)).find((x) => x.is_pot)!.id, at(W1));
    const day = addDays(W1, 21);
    await g.settle(d, at(day));
    const [x, y] = await g.openDebts(d);
    const p = await g.addProof(d, b, { debt: x.id, day, photo: JPG }, at(day));
    await g.vote(d, a, p, true, "", at(day));
    await adm.waiveDebt(d, a, y.id, at(day));
    await assert.rejects(adm.waiveDebt(d, a, y.id, at(day)), /nicht mehr offen/);
    assert.deepEqual((await g.potOf(d)).map((r) => [r.paid, r.open]), [[20, 0]]);
    await adm.changeProof(d, a, p, "invalid", at(day));
    assert.deepEqual((await g.potOf(d)).map((r) => [r.paid, r.open]), [[0, 20]]);
    await adm.emptyPot(d, a, at(day));
    assert.equal((await g.potOf(d)).length + (await g.openDebts(d)).length, 0);
    await assert.rejects(adm.setAdmin(d, a, a.id, false), /eigenen Rechte/);
    await adm.setAdmin(d, a, b.id, true);
    assert.equal((await g.members(d))[1].is_admin, true);
  });
});

test("Profilbild setzen, ersetzen, entfernen", async () => {
  const d = await local();
  const [a] = await crew(d, 2);
  await assert.rejects(g.setAvatar(d, a, Buffer.from("<svg>")), /kein Bild/);
  await g.setAvatar(d, a, JPG, at(W1));
  const v1 = (await g.avatarVersions(d)).get(a.id)!;
  await g.setAvatar(d, a, JPG, at(W1));
  assert.ok((await g.avatarVersions(d)).get(a.id)! > v1);
  assert.deepEqual(Buffer.from((await g.avatarOf(d, a.id)).data), JPG);
  await g.setAvatar(d, a, null);
  assert.equal((await g.avatarVersions(d)).size, 0);
});

describe("Benachrichtigungen", () => {
  const sub = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, p256dh: "B".repeat(87), auth: "a".repeat(22) });
  async function setup() {
    const d = await local();
    const us = await crew(d, 3);
    const tokens = [];
    for (const u of us) { const t = await g.openSession(d, u.id, at(W1)); tokens.push(t); await g.savePush(d, u, t, sub(u.name)); }
    await g.addGoal(d, us[0], { kind: "gym", per_week: 2 }, at(W1));
    const [goal] = await g.goalsOf(d, us[0].id);
    const sent = async (now: Date, code = 201) => {
      const out: string[] = [];
      await flush(d, now, async (s, p) => { out.push(s.endpoint.split("/").pop() + ": " + JSON.parse(p).title); return code; });
      return out.sort();
    };
    return { d, us, tokens, goal, sent };
  }
  test("neuer Beweis, Ergebnis und Anstupsen, nichts doppelt", async () => {
    const { d, us: [a, b, c], goal, sent } = await setup();
    const p = await proof(d, a, goal.id, W1);
    assert.deepEqual(await sent(at(W1)), ["Ben: Anna braucht deine Stimme", "Cem: Anna braucht deine Stimme"]);
    assert.deepEqual(await sent(at(W1)), []);
    await g.vote(d, b, p, true, "", at(W1));
    await assert.rejects(g.nudge(d, b, { proof: p }, at(W1)), /keine Stimme/);
    assert.equal(await g.nudge(d, a, { proof: p }, at(W1)), "Cem angestupst.");
    for (let i = 0; i < 4; i++) await g.nudge(d, a, { proof: p }, at(W1));
    await assert.rejects(g.nudge(d, a, { proof: p }, at(W1)), /schon 5x/);
    await assert.rejects(g.nudge(d, a, { user: c.id }, at(W1)), /schon 5x/);
    await g.nudge(d, a, { user: b.id }, at(W1));
    assert.equal((await sent(at(W1))).length, 6);
    await g.nudge(d, a, { proof: p }, at(W1, 14));
    await g.nudge(d, b, { user: a.id }, at(W1));
    await g.nudge(d, b, { user: a.id }, at(W1));
    await assert.rejects(g.nudge(d, a, { user: a.id }, at(W1)), /gibt es nicht/);
    assert.equal(await g.nudgedBy(d, a.id, at(W1)), "Ben (2x)");
    assert.deepEqual(await sent(at(W1)), ["Anna: Ben stupst dich an 👉", "Anna: Ben stupst dich an 👉", "Cem: Anna wartet auf deine Stimme"]);
    await g.vote(d, c, p, true, "", at(W1));
    assert.deepEqual(await sent(at(W1)), ["Anna: Dein Beweis gilt 💪"]);
  });
  test("eigener Stups-Text landet in Nachricht und Feed, leer nimmt den Standard", async () => {
    const { d, us: [a, b] } = await setup();
    const bodies: string[] = [];
    const run = () => flush(d, at(W1), async (_s, p) => { bodies.push(JSON.parse(p).body); return 201; });
    await g.nudge(d, a, { user: b.id, text: "  Beweg dich,   Ben " }, at(W1)); await run();
    await g.nudge(d, a, { user: b.id, text: " " }, at(W1)); await run();
    await g.nudge(d, a, { user: b.id, text: "x".repeat(300) }, at(W1)); await run();
    assert.equal(bodies[0], "Beweg dich, Ben"); assert.match(bodies[1], /Wochenziel/); assert.equal(bodies[2].length, 100);
    assert.equal((await g.nudgeTexts(d, b.id, at(W1))).length, 2);
    assert.equal((await g.nudgeTexts(d, b.id, at(addDays(W1, 1)))).length, 0);
  });
  test("Sonntag genau einmal, nur wem etwas fehlt", async () => {
    const { d, us: [a, b, c], goal, sent } = await setup();
    const sunday = addDays(W1, 6);
    await g.addGoal(d, b, { kind: "gym", per_week: 1 }, at(W1));
    await proof(d, b, (await g.goalsOf(d, b.id))[0].id, W1, [a, c]);
    void goal; await sent(at(sunday));
    await g.remind(d, at(addDays(W1, 5))); await g.remind(d, at(sunday, 5));
    assert.deepEqual(await sent(at(sunday)), []);
    await g.remind(d, at(sunday)); await g.remind(d, at(sunday, 14));
    assert.deepEqual(await sent(at(sunday)), ["Anna: Letzter Tag der Woche"]);
  });
  test("Abmelden und abgelaufene Geräte bekommen nichts, alte Nachrichten verfallen", async () => {
    const { d, us: [a, b, c], tokens, goal, sent } = await setup();
    await g.closeSession(d, tokens[1]);
    await proof(d, a, goal.id, W1);
    assert.deepEqual(await sent(at(W1), 410), ["Cem: Anna braucht deine Stimme"]);
    await proof(d, a, goal.id, addDays(W1, 1));
    assert.deepEqual(await sent(at(addDays(W1, 1))), []);
    await g.testPush(d, a, at(W1));
    assert.deepEqual(await sent(at(addDays(W1, 3))), []);
    void b; void c;
  });
  test("nur bekannte Push-Dienste, Schlüssel bleibt gleich", async () => {
    const { d, us: [a], tokens } = await setup();
    for (const e of ["https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/x"]) assert.ok(knownService(e));
    for (const e of ["http://fcm.googleapis.com/x", "https://evil.com/fcm.googleapis.com", "https://fcm.googleapis.com.evil.com/x", "https://127.0.0.1/x", "https://evilpush.apple.com.de/x", "https://xpush.apple.com/x", "x"]) assert.ok(!knownService(e), e);
    await assert.rejects(g.savePush(d, a, tokens[0], { ...sub("x"), endpoint: "https://localhost/x" }), /nicht unterstützt/);
    assert.deepEqual(await pushKeys(d), await pushKeys(d));
  });
});

describe("Beweise", () => {
  test("erst wenn alle abgestimmt haben, entscheidet die Mehrheit", async () => {
    const d = await local();
    const [a, b, c, e] = await crew(d, 4);
    await g.addGoal(d, a, { kind: "gym", per_week: 3 }, at(W1));
    const [goal] = await g.goalsOf(d, a.id);
    const p = await proof(d, a, goal.id, W1, [b]);
    assert.equal(await status(d, p), "pending");
    await assert.rejects(g.vote(d, a, p, true, "", at(W1)), /dich selbst/);
    await assert.rejects(g.vote(d, c, p, false, "", at(W1)), /Begründung/);
    await g.vote(d, c, p, false, "Falsches Zeichen", at(W1));
    assert.equal(await status(d, p), "pending");
    assert.deepEqual((await g.proofById(d, p)).missing, ["Dora"]);
    await g.vote(d, e, p, true, "", at(W1));
    assert.equal(await status(d, p), "valid");
    // Zwei weiße reichen nicht mehr, solange jemand fehlt
    const p2 = await proof(d, a, goal.id, addDays(W1, 1), [b, c]);
    assert.equal(await status(d, p2), "pending");
    await g.expire(d, at(addDays(W1, 4)));
    assert.equal(await status(d, p2), "valid");
    // Mehrheit Rot
    const p3 = await proof(d, a, goal.id, addDays(W1, 4), [b]);
    for (const j of [c, e]) await g.vote(d, j, p3, false, "Kein Zeichen", at(addDays(W1, 4)));
    assert.equal(await status(d, p3), "invalid");
    await assert.rejects(g.vote(d, c, p, true, "", at(W1)), /schon entschieden/);
  });
  test("ein Beweis pro Tag, nach Rot neuer Versuch", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, a, { kind: "weight", per_week: 1, start_weight: 90, target_weight: 80 }, at(W1));
    const [goal] = await g.goalsOf(d, a.id);
    await assert.rejects(proof(d, a, goal.id, W1), /kg/);
    const p = await proof(d, a, goal.id, W1, [], 89.4);
    await assert.rejects(proof(d, a, goal.id, W1, [], 89), /heute schon/);
    await g.vote(d, b, p, false, "Kein Zeichen", at(W1));
    assert.equal(await status(d, p), "invalid");
    await proof(d, a, goal.id, W1, [], 89.4);
    await assert.rejects(g.addProof(d, b, { goal: goal.id, day: W1, photo: JPG }, at(W1)), /läuft nicht/);
    await assert.rejects(g.addProof(d, a, { goal: goal.id, day: addDays(W1, -1), photo: JPG }, at(W1)), /neues Handzeichen/);
    await assert.rejects(g.addProof(d, a, { goal: goal.id, day: W1, photo: Buffer.from("<svg>") }, at(W1)), /kein Bild/);
  });
  test("nach 48 Stunden im Zweifel gültig, bei Überzahl Rot nicht", async () => {
    const d = await local();
    const [a, b, c] = await crew(d, 3);
    await g.addGoal(d, a, { kind: "gym", per_week: 3 }, at(W1));
    const [goal] = await g.goalsOf(d, a.id);
    const p1 = await proof(d, a, goal.id, W1);
    const p2 = await proof(d, a, goal.id, addDays(W1, 1));
    await g.vote(d, b, p2, false, "Altes Foto", at(addDays(W1, 1)));
    const p3 = await proof(d, a, goal.id, addDays(W1, 2));
    await g.vote(d, b, p3, false, "Altes Foto", at(addDays(W1, 2)));
    await g.vote(d, c, p3, true, "", at(addDays(W1, 2)));
    await g.expire(d, at(addDays(W1, 5)));
    assert.deepEqual([await status(d, p1), await status(d, p2), await status(d, p3)], ["valid", "invalid", "valid"]);
  });
  test("Handzeichen bleibt am Tag gleich und wechselt danach", async () => {
    const d = await local();
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) { const s = await g.signOf(d, addDays(W1, i)); assert.equal(await g.signOf(d, addDays(W1, i)), s); seen.add(s); }
    assert.equal(seen.size, 8);
  });
});

describe("Wochen", () => {
  test("Punkte, Streak, Joker, Einsatz, Einlösen", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, a, { kind: "gym", per_week: 2 }, at(W1));
    const [goal] = await g.goalsOf(d, a.id);
    const [s1, s2] = await g.stakes(d);
    await g.chooseStake(d, a, s1.id, at(W1));
    // Woche 1 und 2 geschafft
    for (const w of [0, 7]) for (const x of [0, 2]) await proof(d, a, goal.id, addDays(W1, w + x), [b]);
    let s = await of(d, a, at(addDays(W1, 9), 20));
    assert.equal(s.week, 110); assert.equal(s.total, 210); assert.equal(s.streak, 2);
    // Woche 3 halb: Joker. Einsatzwechsel in Woche 4 rettet nicht vor dem alten Einsatz.
    await proof(d, a, goal.id, addDays(W1, 14), [b]);
    await g.chooseStake(d, a, s2.id, at(addDays(W1, 23)));
    s = await of(d, a, at(addDays(W1, 28)));
    const h = (await g.historyOf(d, a.id)).map((x) => [x.status, x.points]).reverse();
    assert.deepEqual(h, [["done", 100], ["done", 110], ["joker", 50], ["missed", 0]]);
    assert.equal(s.streak, 0); assert.equal(s.total, 260);
    const [debt] = await g.openDebts(d);
    assert.equal(debt.text, s1.text);
    // Einlösen
    const day = addDays(W1, 28);
    const p = await g.addProof(d, a, { debt: debt.id, day, photo: JPG }, at(day));
    await g.vote(d, b, p, true, "", at(day));
    assert.equal((await g.openDebts(d)).length, 0);
    // Doppelt werten ändert nichts
    await Promise.all([g.settle(d, at(day)), g.settle(d, at(day))]);
    assert.equal((await g.historyOf(d, a.id)).length, 4);
    // Richterpunkte: Ben hat 6 Mal gerichtet
    assert.equal((await of(d, b, at(day))).total, 12);
  });
  test("Griechenland-Pott zählt erst nach gültigem Beweis, alter Betrag bleibt", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, a, { kind: "gym", per_week: 1 }, at(W1));
    await g.chooseStake(d, a, (await g.stakes(d)).find((s) => s.is_pot)!.id, at(W1));
    // Woche 1: Joker, Woche 2: 20 €, danach neuer Betrag, Woche 3: 35 €
    await g.settle(d, at(addDays(W1, 14)));
    await assert.rejects(g.setPotAmount(d, b, 35), /nur ein Admin/);
    await assert.rejects(g.setPotAmount(d, a, 0), /Betrag/);
    await g.setPotAmount(d, a, 35);
    const day = addDays(W1, 21);
    await g.settle(d, at(day));
    const debts = await g.openDebts(d);
    assert.deepEqual(debts.map((x) => x.text), ["20 € in den Griechenland-Pott", "35 € in den Griechenland-Pott"]);
    const p = await g.addProof(d, a, { debt: debts[0].id, day, photo: JPG }, at(day));
    assert.equal((await g.potOf(d))[0].paid, 0);
    await g.vote(d, b, p, true, "", at(day));
    const [pot] = await g.potOf(d);
    assert.deepEqual([pot.paid, pot.open], [20, 35]);
  });
  test("Woche wartet auf offene Beweise", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, a, { kind: "gym", per_week: 1 }, at(W1));
    const [goal] = await g.goalsOf(d, a.id);
    await proof(d, a, goal.id, addDays(W1, 6));
    let s = await of(d, a, at(addDays(W1, 7)));
    assert.equal(s.open, W1); assert.equal((await g.historyOf(d, a.id)).length, 0);
    s = await of(d, a, at(addDays(W1, 9)));
    assert.equal(s.open, null); assert.equal(s.total, 100);
    assert.equal((await g.historyOf(d, a.id))[0].status, "done");
    void b;
  });
  test("Einstieg mitten in der Woche kostet nichts, Pause friert Streak ein", async () => {
    const d = await local();
    const [a, b] = await crew(d, 2, addDays(W1, 3));
    await g.addGoal(d, a, { kind: "gym", per_week: 3 }, at(addDays(W1, 3)));
    const [goal] = await g.goalsOf(d, a.id);
    for (const x of [7, 8, 9]) await proof(d, a, goal.id, addDays(W1, x), [b]);
    // Zusatzziel mitten in der Woche ändert die laufende Woche nicht
    await g.addGoal(d, a, { kind: "custom", title: "Laufen", per_week: 2 }, at(addDays(W1, 10)));
    assert.equal((await of(d, a, at(addDays(W1, 10)))).week, 100);
    await g.setPause(d, a, "next", "Urlaub", true, at(addDays(W1, 10)));
    await g.settle(d, at(addDays(W1, 23)));
    assert.deepEqual((await g.historyOf(d, a.id)).map((x) => x.status).reverse(), ["warmup", "done", "pause"]);
    assert.equal((await of(d, a, at(addDays(W1, 23)))).streak, 1);
    assert.equal((await g.openDebts(d)).length, 0);
  });
});

test("läuft auch über den Postgres-Treiber (DATABASE_URL)", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const pg = await PGlite.create();
  const server = new PGLiteSocketServer({ db: pg, port: 54329, host: "127.0.0.1", maxConnections: 10 });
  await server.start();
  const d = await openRemote("postgres://postgres@127.0.0.1:54329/postgres?sslmode=disable");
  try {
    const [a, b] = await crew(d, 2);
    await g.addGoal(d, a, { kind: "gym", per_week: 1 }, at(W1));
    const [goal] = await g.goalsOf(d, a.id);
    const p = await proof(d, a, goal.id, W1, [b]);
    await g.comment(d, b, p, "Stark"); await g.react(d, b, p, "🔥");
    const full = await g.proofById(d, p);
    assert.equal(full.status, "valid"); assert.equal(full.comments[0].text, "Stark"); assert.equal(full.reactions.length, 1);
    assert.deepEqual(Buffer.from((await g.photoOf(d, p)).data), JPG);
    assert.equal((await of(d, a, at(addDays(W1, 7)))).total, 100);
  } finally { await d.close(); await server.stop(); await pg.close(); }
});
