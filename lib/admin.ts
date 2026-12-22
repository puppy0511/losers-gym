import type { Db, Q } from "./db.ts";
import { decide, event, Oops, type User } from "./game.ts";
import { dayOf, weekOf } from "./time.ts";

export const adminOnly = (me: User) => { if (!me.is_admin) throw new Oops("Das darf nur ein Admin."); };

const nameOf = async (q: Q, id: number) => {
  const [u] = await q<{ name: string }>("select name from users where id=$1 for update", [id]);
  if (!u) throw new Oops("Diese Person gibt es nicht.");
  return u.name;
};

/** Lässt alle Wochen ab dieser neu werten. Eingelöste und erlassene Einsätze bleiben. */
async function reopenWeeks(q: Q, user: number, week: string) {
  await q("delete from week_results where user_id=$1 and week>=$2", [user, week]);
  await q("delete from events where user_id=$1 and week>=$2", [user, week]);
  await q(`delete from debts b where user_id=$1 and week>=$2 and settled_at is null and waived_at is null
    and not exists(select 1 from proofs where debt_id=b.id)`, [user, week]);
}

/** Entscheidung überstimmen, neu abstimmen lassen oder löschen. Steht danach für alle sichtbar im Feed. */
export async function changeProof(d: Db, me: User, id: number, to: "valid" | "invalid" | "pending" | "delete", now = new Date()) {
  adminOnly(me);
  await d.tx(async (q) => {
    const [p] = await q<{ user_id: number; goal_id: number | null; debt_id: number | null; day: string; week: string; status: string }>(
      "select user_id,goal_id,debt_id,day::text,week::text,status from proofs where id=$1 for update", [id]);
    if (!p) throw new Oops("Diesen Beweis gibt es nicht mehr.");
    if (p.status === to) throw new Oops("Das ist schon so.");
    const name = await nameOf(q, p.user_id);
    if (to === "delete") await q("delete from proofs where id=$1", [id]);
    else {
      const twin = to !== "invalid" && await q(
        `select 1 from proofs where id<>$1 and status<>'invalid' and not archived and ((goal_id=$2 and day=$3) or debt_id=$4)`, [id, p.goal_id, p.day, p.debt_id]);
      if (twin && twin.length) throw new Oops("Es gibt schon einen neueren Beweis dafür. Lösch den zuerst.");
      if (to === "pending") {
        await q("delete from votes where proof_id=$1", [id]);
        await q("update proofs set status='pending', decided_at=null, created_at=$2 where id=$1", [id, now]);
      } else await q("update proofs set status='pending', decided_at=null where id=$1", [id]);
    }
    if (p.debt_id && p.status === "valid") await q("update debts set settled_at=null where id=$1", [p.debt_id]);
    if (to === "valid" || to === "invalid") await decide(q, id, to, now);
    if (p.goal_id) await reopenWeeks(q, p.user_id, p.week);
    const what = { valid: "auf Gültig gesetzt", invalid: "auf Ungültig gesetzt", pending: "zur neuen Abstimmung freigegeben", delete: "gelöscht" }[to];
    await event(q, "admin", me.id, `hat als Admin einen Beweis von ${name} ${what}`, now);
  });
}

/** Punkte, Serie, Joker und Wochen auf null. Fotos, Ziele, Gewicht und Einsätze bleiben erhalten. */
export async function resetPoints(d: Db, me: User, target: number | "all", now = new Date()) {
  adminOnly(me);
  const day = dayOf(now), week = weekOf(day);
  await d.tx(async (q) => {
    const ids = target === "all" ? (await q<{ id: number }>("select id from users order by id for update")).map((u) => u.id) : [target];
    const name = target === "all" ? "" : await nameOf(q, target);
    for (const id of ids) {
      await q("update users set start_day=$2 where id=$1", [id, week]);
      await q("delete from week_results where user_id=$1", [id]);
      await q("update proofs set archived=true where user_id=$1 and goal_id is not null", [id]);
      await q("update votes set archived=true where user_id=$1", [id]);
      // Mitten in der Woche ist es wieder eine Einstiegswoche, damit der Neustart niemanden einen Einsatz kostet.
      await q("update goals set start_week=$2, warmup=$3 where user_id=$1 and (end_week is null or end_week>=$2)", [id, week, day !== week]);
    }
    await event(q, "admin", me.id, target === "all" ? "hat als Admin alle Punkte zurückgesetzt. Neustart!" : `hat als Admin die Punkte von ${name} zurückgesetzt`, now);
  });
}

export async function waiveDebt(d: Db, me: User, id: number, now = new Date()) {
  adminOnly(me);
  await d.tx(async (q) => {
    const [b] = await q<{ text: string; name: string }>(
      "update debts b set waived_at=$2 from users u where b.id=$1 and u.id=b.user_id and settled_at is null and waived_at is null returning b.text, u.name", [id, now]);
    if (!b) throw new Oops("Dieser Einsatz ist nicht mehr offen.");
    await event(q, "admin", me.id, `hat als Admin ${b.name} einen Einsatz erlassen: ${b.text}`, now);
  });
}
export async function emptyPot(d: Db, me: User, now = new Date()) {
  adminOnly(me);
  await d.tx(async (q) => {
    await q("update debts set waived_at=$1 where amount is not null and waived_at is null", [now]);
    await event(q, "admin", me.id, "hat als Admin den Griechenland-Pott auf 0 € gesetzt", now);
  });
}
export async function setAdmin(d: Db, me: User, target: number, on: boolean, now = new Date()) {
  adminOnly(me);
  if (target === me.id) throw new Oops("Deine eigenen Rechte kannst du nicht ändern.");
  await d.tx(async (q) => {
    const name = await nameOf(q, target);
    await q("update users set is_admin=$2 where id=$1", [target, on]);
    await event(q, "admin", me.id, on ? `hat ${name} zum Admin gemacht` : `hat ${name} die Admin-Rechte entzogen`, now);
  });
}
