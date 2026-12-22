import Link from "next/link";
import { redirect } from "next/navigation";
import { login } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Credentials, Gate } from "@/components/gate";
import { db } from "@/lib/db";
import { getCrew } from "@/lib/game";
import { currentUser } from "@/lib/session";

export default async function Login() {
  if (await currentUser()) redirect("/");
  const crew = await getCrew(await db());
  if (!crew) redirect("/start");
  return <Gate title="LOSERS GYM" text={`Melde dich bei ${crew.name} an.`}><ActionForm action={login} submit="Anmelden" className="stack" tone="big inverse"><Credentials /></ActionForm>
    {crew.open_signup && <Link className="btn big ghost onblack" href="/registrieren">Neu hier? Registrieren</Link>}</Gate>;
}
