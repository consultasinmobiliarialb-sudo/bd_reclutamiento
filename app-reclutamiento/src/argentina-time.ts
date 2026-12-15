/** Argentina has had no daylight saving time since 2009: its clock is always UTC-3. */
const ARGENTINA_OFFSET_MS = -3 * 60 * 60 * 1000;

function argentinaParts(instant: Date): { day: string; time: string } {
  const shifted = new Date(instant.getTime() + ARGENTINA_OFFSET_MS).toISOString();
  return { day: shifted.slice(0, 10), time: shifted.slice(11, 16) };
}

/** The calendar day in Argentina, as YYYY-MM-DD. */
export function argentinaDay(instant: Date): string {
  return argentinaParts(instant).day;
}

/** The clock time in Argentina, as HH:mm. */
export function argentinaTime(instant: Date): string {
  return argentinaParts(instant).time;
}

/** YYYY-MM-DD as dd/mm/aaaa. */
export function formatDay(isoDay: string): string {
  return `${isoDay.slice(8, 10)}/${isoDay.slice(5, 7)}/${isoDay.slice(0, 4)}`;
}

/** A moment shown in Argentina: dd/mm/aaaa HH:mm. */
export function formatArgentinaMoment(iso: string): string {
  const instant = new Date(iso);
  return `${formatDay(argentinaDay(instant))} ${argentinaTime(instant)}`;
}

/** Days between two YYYY-MM-DD dates (later minus earlier). */
export function daysBetween(earlierDay: string, laterDay: string): number {
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.round((Date.parse(laterDay) - Date.parse(earlierDay)) / dayMs);
}

/** Reads dd/mm/aaaa or YYYY-MM-DD as YYYY-MM-DD; null when the text is neither. */
export function parseDay(text: string): string | null {
  const trimmed = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return isValidDay(trimmed) ? trimmed : null;
  if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) return null;
  const [day, month, year] = trimmed.split("/").map((part) => part.padStart(2, "0"));
  const candidate = `${String(year)}-${String(month)}-${String(day)}`;
  return isValidDay(candidate) ? candidate : null;
}

function isValidDay(isoDay: string): boolean {
  const parsed = new Date(`${isoDay}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === isoDay;
}
