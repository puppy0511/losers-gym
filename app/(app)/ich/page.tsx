import Link from "next/link";
import { addGoal, addWeight, changeName, changePassword, endGoal, logout, setPause } from "@/app/actions";
import { ActionForm, AvatarForm, GoalFields, InviteLink, PushToggle } from "@/components/client";
import { Plate } from "@/components/ui";
import { WeightLog } from "@/components/weight";
import { db } from "@/lib/db";
import { avatarVersions, getCrew, jokerFree, pausesOf, potOf, stakeOf, standings, weightLog } from "@/lib/game";
import { pushKeys } from "@/lib/push";
import { requireUser } from "@/lib/session";
import { addDays, dayOf, daysUntil, kg, TRIP_DAY, weekOf } from "@/lib/time";

export default async function Me() {
  const me = await requireUser(), d = await db(), now = new Date(), week = weekOf(dayOf(now));
  const my = (await standings(d, now)).find((s) => s.user.id === me.id)!;
  const [crew, stake, pauses, joker, pics, pot, keys, weights] = await Promise.all([getCrew(d), stakeOf(d, me.id, now), pausesOf(d, me.id, week), jokerFree(d, me.id, now), avatarVersions(d), potOf(d), pushKeys(d), weightLog(d, me.id)]);
  const target = my.goals.find((g) => g.goal.kind === "weight")?.goal.target_weight;
  const left = daysUntil(TRIP_DAY, dayOf(now)), paid = pot.reduce((s, p) => s + p.paid, 0);
  return (
    <>
      <header className="top"><h1>{me.name}</h1><Link href={`/p/${me.id}`}>Profil ansehen</Link></header>

      <section className="avatar"><Plate id={me.id} name={me.name} color={me.color} size={96} /><AvatarForm has={pics.has(me.id)} /></section>

      <section className="trip" aria-label="Griechenland-Countdown">
        <h2>Griechenland 🇬🇷</h2>
        {left > 0 ? <p><b className="days">{left}</b> {left === 1 ? "Tag" : "Tage"}</p> : <p><b className="days">{left === 0 ? "Heute!" : "Schön war’s"}</b></p>}
        <p className="trip-sub">{left > 0 ? "Los geht’s am 25. Juli 2027. " : ""}Im Pott: {paid} €</p>
        <span className="sun" aria-hidden /><span className="sea" aria-hidden />
      </section>

      <section id="gewicht"><h2>Dein Gewicht</h2>
        <ActionForm action={addWeight} submit="Eintragen" className="inline"><input name="kg" inputMode="decimal" required autoComplete="off" placeholder="Heute in kg, z. B. 82,5" aria-label="Gewicht heute in kg" /></ActionForm>
        {weights.length === 0 && <p className="hint">Trag dich ein, wann du willst, auch ohne Ziel und Foto. Punkte gibt es dafür nicht.</p>}
        <WeightLog rows={weights} target={target} edit /></section>

      <section><h2>Benachrichtigungen</h2><PushToggle publicKey={keys.public} /></section>

      <section id="ziele"><h2>Deine Ziele</h2>
        <ul className="rows">
          {my.goals.map(({ goal: g, counts }) => (
            <li key={g.id}><span><b>{g.title}, {g.per_week}x pro Woche</b><small>
              {g.kind === "weight" ? `von ${kg(g.start_weight!)} auf ${kg(g.target_weight!)}. ` : ""}{g.end_week ? "Endet am Sonntag." : !counts ? "Zählt ab Montag." : my.warmup ? "Einstiegswoche: verpassen kostet nichts." : ""}</small></span>
              {!g.end_week && <ActionForm action={endGoal} submit="Beenden" tone="ghost small" confirm={`${g.title} zum Ende der Woche beenden?`}><input type="hidden" name="id" value={g.id} /></ActionForm>}
            </li>))}
        </ul>
        <details className="card" open={my.goals.length === 0}><summary>Neues Ziel</summary><ActionForm action={addGoal} submit="Ziel setzen" className="stack"><GoalFields /></ActionForm></details>
      </section>

      <section><h2>Einsatz</h2>
        <ul className="rows"><li><span><b>{stake.current?.text ?? "Noch nichts gewählt"}</b>{stake.next && <small>Ab Montag: {stake.next.text}</small>}</span><Link className="btn ghost small" href="/einsaetze">Ändern</Link></li></ul>
        <p className="hint">{joker ? "Dein Joker für diesen Monat ist noch frei. Er rettet automatisch die erste verpasste Woche." : "Dein Joker für diesen Monat ist verbraucht."}</p>
      </section>

      <section><h2>Pause</h2><p className="hint">Krank oder im Urlaub: kein Einsatz fällig, deine Serie bleibt stehen. Alle sehen deine Begründung.</p>
        <ul className="rows">{(["this", "next"] as const).map((w) => {
          const p = pauses.find((x) => x.week === (w === "this" ? week : addDays(week, 7)));
          const label = w === "this" ? "Diese Woche" : "Nächste Woche";
          return <li key={w}><span><b>{label}</b>{p && <small>Pause: {p.reason}</small>}</span>
            <ActionForm action={setPause} submit={p ? "Aufheben" : "Pausieren"} tone="ghost small" className="inline">
              <input type="hidden" name="which" value={w} /><input type="hidden" name="on" value={p ? "0" : "1"} />
              {!p && <input name="reason" required maxLength={60} placeholder="Grund" aria-label={`Grund für die Pause: ${label}`} />}
            </ActionForm></li>;
        })}</ul>
      </section>

      <section><h2>{crew.name}</h2><InviteLink code={crew.invite_code} crew={crew.name} />
        {me.is_admin && <p><Link className="btn ghost" href="/admin">Admin-Bereich</Link></p>}
      </section>

      <section><h2>Konto</h2>
        <details className="card"><summary>Namen ändern</summary><ActionForm action={changeName} submit="Ändern" className="stack">
          <label className="field">Dein neuer Name<input name="name" required minLength={2} maxLength={24} autoComplete="off" placeholder={me.name} /><small>Mit diesem Namen meldest du dich danach auch an.</small></label></ActionForm></details>
        <details className="card"><summary>Passwort ändern</summary><ActionForm action={changePassword} submit="Ändern" className="stack">
          <label className="field">Altes Passwort<input type="password" name="old" required autoComplete="current-password" /></label>
          <label className="field">Neues Passwort<input type="password" name="next" required minLength={8} autoComplete="new-password" /></label></ActionForm></details>
        <form action={logout}><button className="btn ghost">Abmelden</button></form>
      </section>
    </>
  );
}
