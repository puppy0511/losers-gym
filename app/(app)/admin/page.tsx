import Link from "next/link";
import { redirect } from "next/navigation";
import { emptyPot, removeMember, renameCrew, renewInvite, resetPassword, resetPoints, setAdmin, setSignup, waiveDebt } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { Plate } from "@/components/ui";
import { db } from "@/lib/db";
import { getCrew, openDebts, potOf, standings } from "@/lib/game";
import { requireUser } from "@/lib/session";
import { weekLabel } from "@/lib/time";

export default async function Admin() {
  const me = await requireUser();
  if (!me.is_admin) redirect("/ich");
  const d = await db(), all = await standings(d);
  const [crew, debts, pot] = await Promise.all([getCrew(d), openDebts(d), potOf(d)]);
  const id = (n: number) => <input type="hidden" name="id" value={n} />;
  return (
    <>
      <header className="top"><h1>Admin</h1><Link href="/ich">Zurück</Link></header>
      <p className="hint">Was du hier änderst, steht für alle sichtbar im Feed, nur Passwörter und Einstellungen nicht. Einen Beweis änderst du, indem du sein Foto im Feed antippst.</p>

      <section><h2>Personen</h2>
        {all.map(({ user: u, total, streak }) => (
          <details key={u.id} className="card person"><summary><Plate id={u.id} name={u.name} color={u.color} size={36} /><span><b>{u.name}</b><small>{total} Punkte, {streak} in Folge{u.is_admin ? ", Admin" : ""}</small></span></summary>
            <div className="acts">
              <ActionForm action={resetPoints} submit="Punkte zurücksetzen" tone="ghost small" confirm={`Punkte, Serie und Wochen von ${u.name} auf null setzen? Das lässt sich nicht rückgängig machen. Fotos und Ziele bleiben.`}>{id(u.id)}</ActionForm>
              {u.id !== me.id && <>
                <ActionForm action={resetPassword} submit="Neues Passwort" tone="ghost small" confirm={`Neues Passwort für ${u.name} erzeugen? Das alte gilt dann nicht mehr.`}>{id(u.id)}</ActionForm>
                <ActionForm action={setAdmin} submit={u.is_admin ? "Admin entziehen" : "Zum Admin machen"} tone="ghost small" confirm={u.is_admin ? `${u.name} die Admin-Rechte entziehen?` : `${u.name} zum Admin machen? Admins können alles auf dieser Seite, auch Leute entfernen.`}>{id(u.id)}<input type="hidden" name="on" value={u.is_admin ? "0" : "1"} /></ActionForm>
                <ActionForm action={removeMember} submit="Entfernen" tone="redbtn small" confirm={`${u.name} endgültig entfernen? Alle Beweise, Fotos und Punkte dieser Person werden gelöscht.`}>{id(u.id)}</ActionForm></>}
            </div></details>))}
      </section>

      <section><h2>Offene Einsätze</h2>{debts.length === 0 && <p className="hint">Niemand schuldet etwas.</p>}
        <ul className="rows">{debts.map((b) => <li key={b.id}><Plate id={b.user_id} name={b.name} color={b.color} size={32} /><span><b>{b.name}</b><small>{b.text}, Woche {weekLabel(b.week)}</small></span>
          <ActionForm action={waiveDebt} submit="Erlassen" tone="ghost small" confirm={`${b.name} diesen Einsatz erlassen? ${b.text}`}>{id(b.id)}</ActionForm></li>)}</ul></section>

      <section><h2>Alles zurücksetzen</h2>
        <ActionForm action={resetPoints} submit="Alle Punkte auf null" tone="redbtn" confirm="Punkte, Serien und Wochen von ALLEN auf null setzen? Das lässt sich nicht rückgängig machen. Fotos, Ziele und offene Einsätze bleiben."><input type="hidden" name="all" value="1" /></ActionForm>
        <ActionForm action={emptyPot} submit={`Griechenland-Pott leeren (${pot.reduce((s, p) => s + p.paid, 0)} €)`} tone="redbtn" confirm="Den Pott auf 0 € setzen? Auch offene Schulden für den Pott verfallen. Das lässt sich nicht rückgängig machen." /></section>

      <section><h2>Gruppe</h2>
        <ActionForm action={renameCrew} submit="Umbenennen" tone="ghost" className="inline"><input name="name" required minLength={2} maxLength={30} autoComplete="off" placeholder={crew.name} aria-label="Neuer Name der Gruppe" /></ActionForm>
        <p className="hint">{crew.open_signup ? "Wer die Adresse kennt, kann sich registrieren. Sind alle dabei, schließ die Registrierung." : "Registrierung geschlossen. Neue kommen nur über den Einladungslink rein."}</p>
        <ActionForm action={setSignup} submit={crew.open_signup ? "Registrierung schließen" : "Registrierung öffnen"} tone="ghost"><input type="hidden" name="open" value={crew.open_signup ? "0" : "1"} /></ActionForm>
        <ActionForm action={renewInvite} submit="Einladungslink erneuern" tone="ghost" confirm="Der alte Link funktioniert dann nicht mehr. Erneuern?" />
        <p><Link href="/einsaetze">Betrag für den Pott ändern</Link></p></section>
    </>
  );
}
