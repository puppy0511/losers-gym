/** Reine Spielregeln, ohne Datenbank. */
export const WEEK_POINTS = 100;
export const STREAK_STEP = 10;
export const STREAK_MAX = 50;
export const JUDGE_POINTS = 2;
export const JUDGE_MAX = 20;
export const DECIDE_HOURS = 48;

export interface GoalRow {
  id: number; user_id: number; kind: "gym" | "weight" | "custom"; title: string; per_week: number;
  start_weight: number | null; target_weight: number | null;
  start_week: string; warmup: boolean; end_week: string | null;
}

/** Ziele, die in dieser Woche zählen. Mitten in der Woche begonnene zählen nur, wenn es sonst keine gibt. */
export function countedGoals(goals: GoalRow[], week: string) {
  const active = goals.filter((g) => g.start_week <= week && (!g.end_week || g.end_week >= week));
  const regular = active.filter((g) => !(g.warmup && g.start_week === week));
  return regular.length ? { goals: regular, warmup: false } : { goals: active, warmup: active.length > 0 };
}

export function score(goals: GoalRow[], valid: Map<number, number>) {
  const total = goals.reduce((s, g) => s + g.per_week, 0);
  const done = goals.reduce((s, g) => s + Math.min(g.per_week, valid.get(g.id) ?? 0), 0);
  return { total, done, base: total ? Math.round((WEEK_POINTS * done) / total) : 0, full: total > 0 && done === total };
}

/** streak = Zahl der erfüllten Wochen in Folge, die aktuelle eingerechnet. */
export const streakBonus = (streak: number) => Math.min(STREAK_MAX, Math.max(0, streak - 1) * STREAK_STEP);

export type WeekStatus = "done" | "joker" | "pause" | "missed" | "warmup" | "none";
export function closeWeek(o: { full: boolean; total: number; warmup: boolean; paused: boolean; jokerFree: boolean; streak: number }):
  { status: WeekStatus; streak: number } {
  if (o.full) return { status: "done", streak: o.streak + 1 };
  if (o.paused) return { status: "pause", streak: o.streak };
  if (!o.total) return { status: "none", streak: 0 };
  if (o.warmup) return { status: "warmup", streak: o.streak };
  if (o.jokerFree) return { status: "joker", streak: o.streak };
  return { status: "missed", streak: 0 };
}

/** Alle anderen müssen abstimmen, dann entscheidet die Mehrheit. Gleichstand: im Zweifel für den Sportler. */
export const majority = (white: number, red: number): "valid" | "invalid" => (white >= red ? "valid" : "invalid");
export function verdict(white: number, red: number, members: number): "valid" | "invalid" | "pending" {
  const votes = white + red;
  return votes > 0 && votes >= members - 1 ? majority(white, red) : "pending";
}

/** Reichen die restlichen Tage noch? Pro Ziel zählt ein Beweis am Tag. */
export function pace(goals: { goal: GoalRow; valid: number; pending: number; counts: boolean }[], daysLeft: number) {
  const missing = Math.max(0, ...goals.filter((g) => g.counts).map((g) => g.goal.per_week - g.valid - g.pending));
  return missing === 0 ? "ok" : missing > daysLeft ? "lost" : missing === daysLeft ? "tight" : "ok";
}
