"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { db, type Db } from "@/lib/db";
import * as admin from "@/lib/admin";
import * as g from "@/lib/game";
import * as posts from "@/lib/posts";
import { flush } from "@/lib/push";
import { endSession, requireUser, sessionToken, startSession } from "@/lib/session";

export type Result = { error?: string; ok?: string };
const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v : ""; };
const int = (f: FormData, k: string) => { const n = Number(str(f, k)); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
const dec = (f: FormData, k: string) => { const s = str(f, k).trim().replace(",", "."); return s ? Number(s) : NaN; };

async function guard(fn: () => Promise<string | void>): Promise<Result> {
  try {
    return { ok: (await fn()) || "" };
  } catch (e) {
    if (e instanceof g.Oops) return { error: e.message };
    console.error(e);
    return { error: "Das hat nicht geklappt. Versuch es nochmal." };
  }
}
/** Für alles, was einen Login braucht. */
async function act(fn: (d: Db, me: g.User) => Promise<string | void>): Promise<Result> {
  const me = await requireUser();
  const r = await guard(async () => fn(await db(), me));
  after(async () => { await flush(await db()); });
  revalidatePath("/", "layout");
  return r;
}

export async function createCrew(_: Result, f: FormData): Promise<Result> {
  const r = await guard(async () => startSession((await g.createCrew(await db(), str(f, "crew"), str(f, "name"), str(f, "pass"))).id));
  if (!r.error) redirect("/");
  return r;
}
export async function joinCrew(_: Result, f: FormData): Promise<Result> {
  const r = await guard(async () => startSession((await g.joinCrew(await db(), str(f, "code"), str(f, "name"), str(f, "pass"))).id));
  if (!r.error) redirect("/");
  return r;
}
export async function register(_: Result, f: FormData): Promise<Result> {
  const r = await guard(async () => startSession((await g.register(await db(), str(f, "name"), str(f, "pass"))).id));
  if (!r.error) redirect("/");
  return r;
}
export async function login(_: Result, f: FormData): Promise<Result> {
  const r = await guard(async () => startSession((await g.login(await db(), str(f, "name"), str(f, "pass"))).id));
  if (!r.error) redirect("/");
  return r;
}
export async function logout() { await endSession(); redirect("/login"); }

export const addGoal = async (_: Result, f: FormData) => act(async (d, me) => {
  await g.addGoal(d, me, { kind: str(f, "kind"), title: str(f, "title"), per_week: int(f, "per_week"), start_weight: dec(f, "start_weight"), target_weight: dec(f, "target_weight") });
  return "Ziel gespeichert.";
});
export const endGoal = async (_: Result, f: FormData) => act((d, me) => g.endGoal(d, me, int(f, "id")));
export const addStake = async (_: Result, f: FormData) => act(async (d, me) => { await g.addStake(d, me, str(f, "text")); return "Steht auf der Liste."; });
export const removeStake = async (_: Result, f: FormData) => act((d, me) => g.removeStake(d, me, int(f, "id")));
export const chooseStake = async (_: Result, f: FormData) => act((d, me) => g.chooseStake(d, me, int(f, "id")));
export const setPause = async (_: Result, f: FormData) => act((d, me) =>
  g.setPause(d, me, str(f, "which") === "next" ? "next" : "this", str(f, "reason"), str(f, "on") === "1"));

export async function addProof(_: Result, f: FormData): Promise<Result> {
  const r = await act(async (d, me) => {
    const photos = f.getAll("photo").filter((x): x is File => x instanceof File && x.size > 0);
    if (!photos.length) throw new g.Oops("Mach zuerst ein Foto.");
    const [kind, id] = str(f, "for").split(":");
    await g.addProof(d, me, {
      goal: kind === "goal" ? Number(id) || 0 : undefined, debt: kind === "debt" ? Number(id) || 0 : undefined,
      day: str(f, "day"), photo: await Promise.all(photos.map(async (x) => Buffer.from(await x.arrayBuffer()))), note: str(f, "note"), weight: dec(f, "weight"),
    });
  });
  if (!r.error) redirect("/");
  return r;
}
export const setAvatar = async (_: Result, f: FormData) => act(async (d, me) => {
  const photo = f.get("photo");
  await g.setAvatar(d, me, photo instanceof File && photo.size ? Buffer.from(await photo.arrayBuffer()) : null);
});
export const addWeight = async (_: Result, f: FormData) => act(async (d, me) => { await g.addWeight(d, me, dec(f, "kg")); return "Eingetragen."; });
export const removeWeight = async (_: Result, f: FormData) => act(async (d, me) => { await g.removeWeight(d, me, str(f, "day")); });
export async function removeProof(_: Result, f: FormData): Promise<Result> {
  const r = await act((d, me) => g.removeProof(d, me, int(f, "id")));
  if (!r.error) redirect("/");
  return r;
}
export async function changeProof(_: Result, f: FormData): Promise<Result> {
  const to = (["valid", "invalid", "pending", "delete"] as const).find((x) => x === str(f, "to"));
  const r = await act(async (d, me) => { if (to) await admin.changeProof(d, me, int(f, "id"), to); return "Geändert."; });
  if (!r.error && to === "delete") redirect("/");
  return r;
}
export const resetPoints = async (_: Result, f: FormData) => act(async (d, me) => { await admin.resetPoints(d, me, str(f, "all") === "1" ? "all" : int(f, "id")); return "Zurückgesetzt."; });
export const waiveDebt = async (_: Result, f: FormData) => act((d, me) => admin.waiveDebt(d, me, int(f, "id")));
export const emptyPot = async (_: Result, _f: FormData) => act(async (d, me) => { await admin.emptyPot(d, me); return "Der Pott steht auf 0 €."; });
export const setAdmin = async (_: Result, f: FormData) => act((d, me) => admin.setAdmin(d, me, int(f, "id"), str(f, "on") === "1"));
export const vote = async (_: Result, f: FormData) => act((d, me) => g.vote(d, me, int(f, "id"), str(f, "ok") === "1", str(f, "reason")));
export async function addPost(_: Result, f: FormData): Promise<Result> {
  const r = await act(async (d, me) => {
    const files = f.getAll("photo").filter((x): x is File => x instanceof File && x.size > 0);
    await posts.addPost(d, me, { text: str(f, "text"), photos: await Promise.all(files.map(async (x) => Buffer.from(await x.arrayBuffer()))) });
  });
  if (!r.error) redirect("/");
  return r;
}
export async function removePost(_: Result, f: FormData): Promise<Result> {
  const r = await act((d, me) => posts.removePost(d, me, int(f, "id")));
  if (!r.error) redirect("/");
  return r;
}
export const commentPost = async (_: Result, f: FormData) => act((d, me) => posts.commentPost(d, me, int(f, "id"), str(f, "text")));
export const reactPost = async (_: Result, f: FormData) => act((d, me) => posts.reactPost(d, me, int(f, "id"), str(f, "emoji")));
export const comment = async (_: Result, f: FormData) => act((d, me) => g.comment(d, me, int(f, "id"), str(f, "text")));
export const react = async (_: Result, f: FormData) => act((d, me) => g.react(d, me, int(f, "id"), str(f, "emoji")));

export const changeName = async (_: Result, f: FormData) => act(async (d, me) => `Du heißt jetzt ${await g.changeName(d, me, str(f, "name"))}. Damit meldest du dich ab jetzt auch an.`);
export const renameCrew = async (_: Result, f: FormData) => act(async (d, me) => { await g.renameCrew(d, me, str(f, "name")); return "Gespeichert."; });
export const changePassword = async (_: Result, f: FormData) => act(async (d, me) => {
  await g.changePassword(d, me.id, str(f, "old"), str(f, "next")); return "Passwort geändert.";
});
export const resetPassword = async (_: Result, f: FormData) => act(async (d, me) => {
  const r = await g.resetPassword(d, me, int(f, "id"));
  return `Neues Passwort für ${r.name}: ${r.pass}`;
});
export const setPotAmount = async (_: Result, f: FormData) => act(async (d, me) => { await g.setPotAmount(d, me, int(f, "amount")); return "Betrag gespeichert."; });
export const setSignup = async (_: Result, f: FormData) => act((d, me) => g.setSignup(d, me, str(f, "open") === "1"));
export const removeMember = async (_: Result, f: FormData) => act((d, me) => g.removeMember(d, me, int(f, "id")));
export const renewInvite = async (_: Result, _f: FormData) => act((d, me) => g.renewInvite(d, me));

export const nudge = async (_: Result, f: FormData) => act((d, me) => g.nudge(d, me, { user: int(f, "user"), proof: int(f, "proof"), text: str(f, "text") }));
export const testPush = async () => act(async (d, me) => { await g.testPush(d, me); });
export async function savePush(s: { endpoint: string; p256dh: string; auth: string }): Promise<Result> {
  const me = await requireUser();
  return guard(async () => g.savePush(await db(), me, await sessionToken(), { endpoint: String(s?.endpoint), p256dh: String(s?.p256dh), auth: String(s?.auth) }));
}
export async function dropPush(endpoint: string): Promise<Result> {
  const me = await requireUser();
  return guard(async () => { await g.dropPush(await db(), me, String(endpoint)); });
}
