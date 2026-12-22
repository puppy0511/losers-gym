import { addStake, chooseStake, removeStake, setPotAmount } from "@/app/actions";
import { ActionForm } from "@/components/client";
import { db } from "@/lib/db";
import { getCrew, stakeOf, stakes } from "@/lib/game";
import { requireUser } from "@/lib/session";

export default async function Stakes() {
  const me = await requireUser(), d = await db();
  const [list, mine, crew] = await Promise.all([stakes(d), stakeOf(d, me.id), getCrew(d)]);
  const active = mine.next ?? mine.current;
  return (
    <>
      <header className="top"><h1>Einsätze</h1></header>
      <section className="platform text">
        <p>Wenn du eine Woche verpasst</p>
        <b className="stake">{mine.current?.text ?? "Noch nichts gewählt"}</b>
        {mine.next && <p>Ab Montag: {mine.next.text}</p>}
      </section>
      <p className="lead">Such dir einen aus der Liste. Ein Wechsel gilt ab dem nächsten Montag.</p>
      <ul className="rows stakes">
        {list.map((s) => (
          <li key={s.id} className={s.id === active?.id ? "sel" : ""}>
            <span><b>{s.text}</b>{s.is_pot && <small>{crew.pot_amount} € pro verpasster Woche</small>}</span>
            {s.id === active?.id ? <em>Dein Einsatz</em> : <ActionForm action={chooseStake} submit="Wählen" tone="ghost small"><input type="hidden" name="id" value={s.id} /></ActionForm>}
            {s.created_by === me.id && !s.used && <ActionForm action={removeStake} submit="Löschen" tone="ghost small"><input type="hidden" name="id" value={s.id} /></ActionForm>}
          </li>
        ))}
      </ul>
      {me.is_admin && <section className="card"><h2>Griechenland-Pott</h2>
        <p className="hint">Gilt für Wochen, die ab jetzt gewertet werden. Offene Schulden bleiben gleich. Die App zählt nur mit, das Geld sammelt ihr selbst ein.</p>
        <ActionForm key={crew.pot_amount} action={setPotAmount} submit="Speichern" className="stack"><label className="field">Betrag pro verpasster Woche (€)<input name="amount" type="number" inputMode="numeric" min={1} max={500} step={1} required defaultValue={crew.pot_amount} /></label></ActionForm>
      </section>}
      <section className="card"><h2>Eigenen Einsatz erfinden</h2>
        <ActionForm action={addStake} submit="Auf die Liste" className="stack"><label className="field">Einsatz<input name="text" required maxLength={100} placeholder="z. B. Pizza für alle" /></label></ActionForm>
      </section>
    </>
  );
}
