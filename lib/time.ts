export const ZONE = "Europe/Berlin";
const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** Kalendertag in deutscher/österreichischer Zeit, als YYYY-MM-DD. */
export const dayOf = (d: Date) => fmt.format(d);

export function addDays(day: string, n: number) {
  const d = new Date(day + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Montag der Woche. */
export function weekOf(day: string) {
  const wd = new Date(day + "T12:00:00Z").getUTCDay();
  return addDays(day, -((wd + 6) % 7));
}
/** Abreise nach Griechenland. */
export const TRIP_DAY = "2027-07-25";
export const daysUntil = (day: string, today: string) => Math.round((Date.parse(day) - Date.parse(today)) / 864e5);
export function dayLabel(day: string) {
  return new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));
}
export function weekLabel(week: string) {
  return `${dayLabel(week)} – ${dayLabel(addDays(week, 6))}`;
}
export function ago(d: Date, now = new Date()) {
  const m = Math.max(0, Math.round((+now - +d) / 60000));
  if (m < 1) return "gerade eben";
  if (m < 60) return `vor ${m} Min.`;
  if (m < 1440) return `vor ${Math.floor(m / 60)} Std.`;
  const days = Math.floor(m / 1440);
  return days === 1 ? "vor 1 Tag" : days < 7 ? `vor ${days} Tagen` : dayLabel(dayOf(d));
}
export const kg = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " kg";
