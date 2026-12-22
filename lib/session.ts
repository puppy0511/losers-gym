import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db.ts";
import { closeSession, getCrew, openSession, SESSION_DAYS, userBySession } from "./game.ts";

const NAME = "gueltig_session";

export const currentUser = cache(async () => {
  const token = (await cookies()).get(NAME)?.value;
  return token ? userBySession(await db(), token) : undefined;
});
export const sessionToken = async () => (await cookies()).get(NAME)?.value ?? "";
export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect((await getCrew(await db())) ? "/login" : "/start");
  return u;
}
export async function startSession(user: number) {
  const token = await openSession(await db(), user);
  const secure = ((await headers()).get("x-forwarded-proto") ?? "").startsWith("https");
  (await cookies()).set(NAME, token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: SESSION_DAYS * 86400 });
}
export async function endSession() {
  const jar = await cookies(), token = jar.get(NAME)?.value;
  if (token) await closeSession(await db(), token);
  jar.delete(NAME);
}
