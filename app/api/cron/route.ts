import { db } from "@/lib/db";
import { remind, settle } from "@/lib/game";
import { flush } from "@/lib/push";

export const dynamic = "force-dynamic";

/** Einmal täglich von Vercel aufgerufen. Mehrfaches Aufrufen schadet nicht: remind läuft nur einmal pro Sonntag. */
export async function GET() {
  const d = await db();
  await settle(d);
  await remind(d);
  await flush(d);
  return new Response("ok");
}
