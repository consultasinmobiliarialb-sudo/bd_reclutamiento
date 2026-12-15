import { BadRequestError } from "./app-errors";
import { daysBetween, parseDay } from "./argentina-time";
import { readString } from "./parse";

export interface Cohort {
  startsOn: string;
  name: string;
}

/** The owner's rule: warn when the newest cohort is older than this (the next one is probably missing). */
export const COHORT_STALE_DAYS = 120;
export const COHORT_NAME_MAX = 60;

/** Oldest first. */
export async function listCohorts(db: D1Database): Promise<Cohort[]> {
  const { results } = await db.prepare("SELECT starts_on, name FROM cohorts ORDER BY starts_on").all();
  return results.map((row) => ({
    startsOn: readString(row, "starts_on", "cohorts row"),
    name: readString(row, "name", "cohorts row"),
  }));
}

/** The cohort in force on an application day: the last one starting on or before it; null before the first. */
export function cohortFor(day: string, cohorts: Cohort[]): string | null {
  const started = cohorts.filter((cohort) => cohort.startsOn <= day);
  const last = started.at(-1);
  return last ? last.name : null;
}

/** The newest cohort when it has been in force longer than COHORT_STALE_DAYS, else null. */
export function staleCohort(cohorts: Cohort[], today: string): Cohort | null {
  const newest = cohorts.at(-1);
  if (!newest) return null;
  return daysBetween(newest.startsOn, today) > COHORT_STALE_DAYS ? newest : null;
}

/** Reads the add-cohort form; stops with a message the page shows when a field is wrong. */
export function parseCohortForm(body: Record<string, unknown>): Cohort {
  const startsOn = typeof body.startsOn === "string" ? parseDay(body.startsOn) : null;
  if (startsOn === null) throw new BadRequestError("La fecha de inicio tiene que ser dd/mm/aaaa.");
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length === 0 || name.length > COHORT_NAME_MAX) {
    throw new BadRequestError(
      `El nombre de la cohorte tiene que tener entre 1 y ${String(COHORT_NAME_MAX)} caracteres.`,
    );
  }
  return { startsOn, name };
}

/** Adds a cohort, or renames the one that starts that same day. */
export async function saveCohort(db: D1Database, cohort: Cohort): Promise<void> {
  await db
    .prepare(
      "INSERT INTO cohorts (starts_on, name) VALUES (?, ?) ON CONFLICT (starts_on) DO UPDATE SET name = excluded.name",
    )
    .bind(cohort.startsOn, cohort.name)
    .run();
}

export function parseCohortDay(body: Record<string, unknown>): string {
  const startsOn = typeof body.startsOn === "string" ? parseDay(body.startsOn) : null;
  if (startsOn === null) throw new BadRequestError("No se indicó qué cohorte quitar.");
  return startsOn;
}

/** Removes a cohort row; leads already assigned keep their cohort. */
export async function removeCohort(db: D1Database, startsOn: string): Promise<void> {
  await db.prepare("DELETE FROM cohorts WHERE starts_on = ?").bind(startsOn).run();
}
