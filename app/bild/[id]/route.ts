import { db } from "@/lib/db";
import { avatarOf } from "@/lib/game";
import { currentUser } from "@/lib/session";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Nicht angemeldet", { status: 401 });
  const id = Number((await params).id);
  const p = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await avatarOf(await db(), id) : undefined;
  if (!p) return new Response("Nicht gefunden", { status: 404 });
  // Die Adresse trägt die Version (?v=), ein neues Bild hat also eine neue Adresse.
  return new Response(new Uint8Array(p.data), {
    headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
