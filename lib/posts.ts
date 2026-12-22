import type { Db } from "./db.ts";
import { event, imageType, MAX_PHOTOS, Oops, REACTIONS, type User } from "./game.ts";

/** Spaß-Posts: ohne Handzeichen, Abstimmung, Punkte und Benachrichtigungen. */
export interface Post {
  id: number; user_id: number; name: string; color: number; text: string; created_at: Date; photos: number;
  comments: { id: number; name: string; text: string }[];
  reactions: { emoji: string; user_id: number; name: string }[];
}

// Zeilenumbrüche bleiben erhalten, höchstens eine Leerzeile am Stück.
const tidy = (s: unknown, max: number) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);

export async function addPost(d: Db, me: User, o: { text?: string; photos: Buffer[] }, now = new Date()) {
  const text = tidy(o.text, 500);
  const photos = o.photos.map((data) => ({ data, mime: imageType(data) }));
  if (!text && !photos.length) throw new Oops("Schreib etwas oder nimm ein Foto dazu.");
  if (photos.length > MAX_PHOTOS) throw new Oops(`Höchstens ${MAX_PHOTOS} Fotos pro Post.`);
  if (photos.some((p) => !p.mime)) throw new Oops("Eine Datei ist kein Bild.");
  if (photos.some((p) => p.data.length > 3.5e6)) throw new Oops("Das Foto ist zu groß.");
  return d.tx(async (q) => {
    const [p] = await q<{ id: number }>("insert into posts(user_id,text,created_at) values($1,$2,$3) returning id", [me.id, text, now]);
    for (const [i, x] of photos.entries()) await q("insert into post_photos(post_id,pos,mime,data) values($1,$2,$3,$4)", [p.id, i, x.mime, x.data]);
    return p.id;
  });
}

/** Eigene Posts immer, fremde nur als Admin und dann sichtbar im Feed. */
export async function removePost(d: Db, me: User, id: number, now = new Date()) {
  await d.tx(async (q) => {
    const [p] = await q<{ user_id: number; name: string }>("select p.user_id, u.name from posts p join users u on u.id=p.user_id where p.id=$1 for update of p", [id]);
    if (!p) throw new Oops("Diesen Post gibt es nicht mehr.");
    if (p.user_id !== me.id && !me.is_admin) throw new Oops("Das ist nicht dein Post.");
    await q("delete from posts where id=$1", [id]);
    if (p.user_id !== me.id) await event(q, "admin", me.id, `hat als Admin einen Post von ${p.name} gelöscht`, now);
  });
}

export async function commentPost(d: Db, me: User, id: number, text: string, now = new Date()) {
  const t = tidy(text, 300);
  if (!t) throw new Oops("Schreib erst etwas.");
  const r = await d.q("insert into post_comments(post_id,user_id,text,created_at) select id,$2::int,$3::text,$4::timestamptz from posts where id=$1 returning id", [id, me.id, t, now]);
  if (!r.length) throw new Oops("Diesen Post gibt es nicht mehr.");
}
export async function reactPost(d: Db, me: User, id: number, emoji: string) {
  if (!REACTIONS.includes(emoji)) return;
  const gone = await d.q("delete from post_reactions where post_id=$1 and user_id=$2 and emoji=$3 returning 1 x", [id, me.id, emoji]);
  if (!gone.length) await d.q("insert into post_reactions(post_id,user_id,emoji) select id,$2::int,$3::text from posts where id=$1 on conflict do nothing", [id, me.id, emoji]);
}

async function hydrate(d: Db, where: string, params: unknown[]): Promise<Post[]> {
  const rows = await d.q<Post>(`select p.id,p.user_id,u.name,u.color,p.text,p.created_at,(select count(*)::int from post_photos f where f.post_id=p.id) photos
    from posts p join users u on u.id=p.user_id ${where}`, params);
  if (!rows.length) return [];
  // IDs stammen aus der Datenbank (Ganzzahlen).
  const ids = rows.map((r) => Number(r.id)).join(",");
  const [comments, reactions] = await Promise.all([
    d.q(`select c.id,c.post_id,u.name,c.text from post_comments c join users u on u.id=c.user_id where post_id in (${ids}) order by c.id`),
    d.q(`select r.post_id,r.emoji,r.user_id,u.name from post_reactions r join users u on u.id=r.user_id where post_id in (${ids})`),
  ]);
  const of = (list: any[], id: number) => list.filter((x) => x.post_id === id);
  return rows.map((r) => ({ ...r, created_at: new Date(r.created_at), comments: of(comments, r.id), reactions: of(reactions, r.id) }));
}
export const recentPosts = (d: Db, limit: number) => hydrate(d, "order by p.created_at desc limit $1", [limit]);
export const postById = async (d: Db, id: number) => (await hydrate(d, "where p.id=$1", [id]))[0];
export const postPhoto = async (d: Db, id: number, pos: number) =>
  (await d.q<{ mime: string; data: Uint8Array }>("select mime,data from post_photos where post_id=$1 and pos=$2", [id, pos]))[0];
