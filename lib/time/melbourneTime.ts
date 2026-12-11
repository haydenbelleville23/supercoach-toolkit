/**
 * Kickoff times in Melbourne time, labelled AEDT (daylight saving, UTC+11,
 * from the first Sunday in October to the first Sunday in April) or AEST
 * (UTC+10). One place for Live Scores and the results archive, so a visitor
 * in another time zone sees the same time and label everywhere.
 *
 * The label comes from the UTC offset in force in Melbourne at that moment
 * (Intl's "longOffset"), not from locale name data.
 */
export const MELBOURNE = "Australia/Melbourne";

function parts(date: Date, options: Intl.DateTimeFormatOptions): Record<string, string> {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: MELBOURNE, ...options })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
}

/** "AEDT" or "AEST" for that moment in Melbourne. */
export function melbourneZoneLabel(iso: string): "AEDT" | "AEST" {
  const offset = parts(new Date(iso), { timeZoneName: "longOffset" }).timeZoneName ?? "";
  return offset === "GMT+11:00" ? "AEDT" : "AEST";
}

/** "Thu 9 Apr, 7:40 pm AEST" */
export function formatKickoff(iso: string): string {
  const p = parts(new Date(iso), {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const dayPeriod = String(p.dayPeriod ?? "").toLowerCase();
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute} ${dayPeriod} ${melbourneZoneLabel(iso)}`;
}

/** "THU 7:40 PM AEST" (the Live game strip). */
export function formatKickoffShort(iso: string): string {
  const p = parts(new Date(iso), { weekday: "short", hour: "numeric", minute: "2-digit", hour12: true });
  return `${p.weekday} ${p.hour}:${p.minute} ${p.dayPeriod ?? ""}`.toUpperCase().replace(/\s+/g, " ").trim() + ` ${melbourneZoneLabel(iso)}`;
}
