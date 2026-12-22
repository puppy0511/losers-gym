import Link from "next/link";
import { notFound } from "next/navigation";
import { PostCard } from "@/components/ui";
import { db } from "@/lib/db";
import { postById } from "@/lib/posts";
import { requireUser } from "@/lib/session";

export default async function One({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser(), id = Number((await params).id);
  const p = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await postById(await db(), id) : undefined;
  if (!p) notFound();
  return <><header className="top"><h1>Post</h1><Link href="/">Zum Feed</Link></header><PostCard p={p} me={me} full /></>;
}
