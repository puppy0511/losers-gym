import Link from "next/link";
import { redirect } from "next/navigation";
import { register } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Credentials, Gate } from "@/components/gate";
import { db } from "@/lib/db";
import { getCrew } from "@/lib/game";
import { currentUser } from "@/lib/session";

export default async function Register() {
  if (await currentUser()) redirect("/");
  const crew = await getCrew(await db());
  if (!crew) redirect("/start");
  if (!crew.open_signup) return <Gate title={crew.name} text="Die Registrierung ist gerade geschlossen. Lass dir einen Einladungslink schicken."><Link href="/login" className="btn inverse">Zur Anmeldung</Link></Gate>;
  return <Gate title={crew.name} text="Such dir einen Namen und ein Passwort aus. Mehr braucht es nicht."><ActionForm action={register} submit="Registrieren" className="stack" tone="big inverse"><Credentials isNew /></ActionForm>
    <p>Schon dabei? <Link href="/login">Anmelden</Link></p></Gate>;
}
