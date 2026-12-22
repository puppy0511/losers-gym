import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createCrew } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Credentials, Gate } from "@/components/gate";
import { db } from "@/lib/db";
import { getCrew } from "@/lib/game";

export default async function Start() {
  await connection(); // nie vorab erzeugen: hängt davon ab, ob es die Gruppe schon gibt
  if (await getCrew(await db())) redirect("/login");
  return <Gate title="LOSERS GYM" text="Du bist als Erstes hier. Gründe eure Gruppe, danach lädst du die anderen ein."><ActionForm action={createCrew} submit="Gruppe gründen" className="stack" tone="big inverse">
    <label className="field">Name der Gruppe<input name="crew" required maxLength={30} defaultValue="LOSERS GYM" /></label><Credentials isNew /></ActionForm></Gate>;
}
