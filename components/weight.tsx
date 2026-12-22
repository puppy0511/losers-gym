import { removeWeight } from "@/app/actions";
import type { weightLog } from "@/lib/game";
import { dayLabel, kg } from "@/lib/time";
import { ActionForm, WeightChart } from "./client";

/** Kurve und Werte. Mit edit lassen sich selbst eingetragene Werte löschen. */
export function WeightLog({ rows, target, edit }: { rows: Awaited<ReturnType<typeof weightLog>>; target?: number | null; edit?: boolean }) {
  if (!rows.length) return null;
  const first = rows[0], diff = Math.round((rows[rows.length - 1].kg - first.kg) * 10) / 10;
  return (
    <>
      <WeightChart target={target} points={rows.map((r) => ({ label: dayLabel(r.day), t: Date.parse(r.day), kg: r.kg }))} />
      {rows.length > 1 && <p className="hint">{diff === 0 ? "Unverändert" : `${diff > 0 ? "+" : "−"}${kg(Math.abs(diff))}`} seit {dayLabel(first.day)}</p>}
      <details><summary>Alle Werte</summary><table><tbody>{[...rows].reverse().map((r) => <tr key={r.day}><td>{dayLabel(r.day)}</td><td>{kg(r.kg)}</td>
        <td className="num">{!r.own ? <small>aus Beweis</small> : edit && <ActionForm action={removeWeight} submit="Löschen" tone="ghost small" confirm={`Wert vom ${dayLabel(r.day)} löschen?`}><input type="hidden" name="day" value={r.day} /></ActionForm>}</td></tr>)}</tbody></table></details>
    </>
  );
}
