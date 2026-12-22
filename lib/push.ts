import * as webpush from "web-push";
import type { Db } from "./db.ts";

export interface Message { title: string; body: string; url: string; tag: string }
export interface Sub { endpoint: string; p256dh: string; auth: string }
type Send = (sub: Sub, payload: string, keys: { public: string; private: string }) => Promise<number>;

/** Das Schlüsselpaar entsteht einmal und bleibt in der Datenbank. */
export async function pushKeys(d: Db) {
  const read = () => d.q<{ public: string; private: string }>("select public, private from push_keys");
  const [old] = await read();
  if (old) return old;
  const k = webpush.generateVAPIDKeys();
  await d.q("insert into push_keys(public,private) values($1,$2) on conflict do nothing", [k.publicKey, k.privateKey]);
  return (await read())[0];
}

/** Nur echte Push-Dienste, damit niemand den Server andere Adressen aufrufen lässt. */
export function knownService(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username
      && /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}

const realSend: Send = async (sub, payload, keys) => {
  try {
    const r = await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
      TTL: 86400, timeout: 8000, urgency: "high",
      vapidDetails: { subject: "https://losers-gym.vercel.app", publicKey: keys.public, privateKey: keys.private },
    });
    return r.statusCode;
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode ?? 0;
    if (code !== 404 && code !== 410) console.error("Push fehlgeschlagen", code, new URL(sub.endpoint).hostname);
    return code;
  }
};

/** Verschickt alles Wartende. Jede Nachricht wird zuerst entnommen, damit sie nie doppelt rausgeht. */
export async function flush(d: Db, now = new Date(), send: Send = realSend) {
  const all = await d.q<Message & { user_id: number; created_at: Date }>("delete from outbox returning user_id,title,body,url,tag,created_at");
  const fresh = all.filter((m) => +now - +new Date(m.created_at) < 864e5);
  if (!fresh.length) return 0;
  const [keys, subs] = [await pushKeys(d), await d.q<Sub & { user_id: number }>("select user_id,endpoint,p256dh,auth from push_subs")];
  let sent = 0;
  await Promise.all(fresh.flatMap((m) => subs.filter((s) => s.user_id === m.user_id).map(async (s) => {
    const code = await send(s, JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.tag }), keys);
    if (code === 404 || code === 410) await d.q("delete from push_subs where endpoint=$1", [s.endpoint]);
    else if (code >= 200 && code < 300) sent++;
  })));
  return sent;
}
