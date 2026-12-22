import Link from "next/link";
import { PostForm } from "@/components/client";
import { requireUser } from "@/lib/session";

export default async function NewPost() {
  await requireUser();
  return <><header className="top"><h1>Posten</h1><Link href="/">Abbrechen</Link></header>
    <p className="lead">Nur zum Spaß: ohne Handzeichen, ohne Punkte. Für einen Beweis geh auf <Link href="/beweis">Beweis</Link>.</p><PostForm /></>;
}
