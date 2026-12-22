import { Nav } from "@/components/nav";
import { after } from "next/server";
import { AutoRefresh, PushSync } from "@/components/client";
import { db } from "@/lib/db";
import { expire, queueFor } from "@/lib/game";
import { flush } from "@/lib/push";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser(), d = await db();
  await expire(d);
  after(() => flush(d)); // z. B. Urteile, die gerade durch Zeitablauf gefallen sind
  const queue = await queueFor(d, me.id);
  return <><AutoRefresh /><PushSync /><main>{children}</main><Nav queue={queue.length} /></>;
}
