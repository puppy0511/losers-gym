import { db } from "@/lib/db";
import { postPhoto } from "@/lib/posts";
import { currentUser } from "@/lib/session";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Nicht angemeldet", { status: 401 });
  const id = Number((await params).id), pos = Number(new URL(req.url).searchParams.get("n") ?? 0);
  const ok = Number.isInteger(id) && id > 0 && id < 2 ** 31 && Number.isInteger(pos) && pos >= 0 && pos < 10;
  const p = ok ? await postPhoto(await db(), id, pos) : undefined;
  if (!p) return new Response("Nicht gefunden", { status: 404 });
  return new Response(new Uint8Array(p.data), {
    headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
