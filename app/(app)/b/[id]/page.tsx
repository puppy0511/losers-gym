import Link from "next/link";
import { notFound } from "next/navigation";
import { changeProof } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { ProofCard } from "@/components/ui";
import { db } from "@/lib/db";
import { proofById } from "@/lib/game";
import { requireUser } from "@/lib/session";

export default async function One({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser(), d = await db(), id = Number((await params).id);
  const p = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await proofById(d, id) : undefined;
  if (!p) notFound();
  return <><header className="top"><h1>Beweis</h1><Link href="/">Zum Feed</Link></header><ProofCard p={p} me={me.id} full />
    {me.is_admin && <details className="card"><summary>Als Admin ändern</summary><div className="acts">
      {([["valid", "Auf Gültig setzen", ""], ["invalid", "Auf Ungültig setzen", ""], ["pending", "Neu abstimmen", "Alle Stimmen löschen und neu abstimmen lassen?"], ["delete", "Löschen", "Beweis und Fotos endgültig löschen?"]] as const)
        .filter(([to]) => to !== p.status).map(([to, label, ask]) => <ActionForm key={to} action={changeProof} submit={label} tone={to === "delete" ? "redbtn small" : "ghost small"} confirm={ask || undefined}>
          <input type="hidden" name="id" value={p.id} /><input type="hidden" name="to" value={to} /></ActionForm>)}</div></details>}</>;
}
