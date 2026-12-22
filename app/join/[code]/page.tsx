import Link from "next/link";
import { redirect } from "next/navigation";
import { joinCrew } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Credentials, Gate } from "@/components/gate";
import { db } from "@/lib/db";
import { getCrew } from "@/lib/game";
import { currentUser } from "@/lib/session";

export default async function Join({ params }: { params: Promise<{ code: string }> }) {
  if (await currentUser()) redirect("/");
  const { code } = await params, crew = await getCrew(await db());
  if (crew?.invite_code !== code) return <Gate title="Kein Zutritt" text="Dieser Einladungslink ist nicht mehr gültig. Lass dir einen neuen schicken."><Link href="/login" className="btn inverse">Zur Anmeldung</Link></Gate>;
  return <Gate title={crew.name} text="Du bist eingeladen. Leg dein Konto an."><ActionForm action={joinCrew} submit="Mitmachen" className="stack" tone="big inverse"><input type="hidden" name="code" value={code} /><Credentials isNew /></ActionForm></Gate>;
}
