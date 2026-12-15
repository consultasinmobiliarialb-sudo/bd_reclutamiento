import { argentinaDay } from "./argentina-time";
import { type Cohort, cohortFor, listCohorts } from "./cohorts";
import { buildLead, insertNewLeads, isTestLead, type Lead, parseMetaTime, readAnswers } from "./leads";
import { type GraphClient, type LeadForm, listLeads, listRecruitmentForms } from "./meta";
import { readNumber, readOptionalString, readString } from "./parse";

/** Each run looks 48 h further back than the last good run: Meta sometimes hands leads over late. */
const OVERLAP_MS = 48 * 60 * 60 * 1000;

export const SYNC_TRIGGERS = ["automatica", "manual"] as const;
export type SyncTrigger = (typeof SYNC_TRIGGERS)[number];
export const SYNC_STATUSES = ["ok", "error"] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

export interface SyncRun {
  id: number;
  startedAt: string;
  finishedAt: string;
  trigger: SyncTrigger;
  status: SyncStatus;
  newLeads: number;
  forms: number;
  detail: string;
}

export interface SyncDeps {
  db: D1Database;
  /** The Worker secret META_TOKEN; undefined when it has not been set yet. */
  token: string | undefined;
  fetch: typeof fetch;
  now: () => Date;
}

interface SyncOutcome {
  newLeads: number;
  forms: number;
  detail: string;
}

/** Brings the new leads of every recruitment form into the database and records the run, good or bad. */
export async function runSync(deps: SyncDeps, trigger: SyncTrigger): Promise<SyncRun> {
  const startedAt = deps.now().toISOString();
  try {
    const outcome = await syncLeads(deps, startedAt);
    return await recordRun(deps.db, {
      startedAt,
      finishedAt: deps.now().toISOString(),
      trigger,
      status: "ok",
      ...outcome,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`meta sync failed: ${detail}`);
    const failed = { startedAt, finishedAt: deps.now().toISOString(), trigger, status: "error" as const };
    return await recordRun(deps.db, { ...failed, newLeads: 0, forms: 0, detail });
  }
}

async function syncLeads(deps: SyncDeps, startedAt: string): Promise<SyncOutcome> {
  const client = requireClient(deps);
  const since = await syncWindowStart(deps.db);
  const forms = await listRecruitmentForms(client);
  if (forms.length === 0) {
    throw new Error('El token no ve ningún formulario con "reclut" en el nombre: revisá permisos y páginas asignadas.');
  }
  const newForms = await recordForms(deps.db, forms, startedAt);
  const leads = await collectLeads(client, forms, { since, cohorts: await listCohorts(deps.db) });
  const newLeads = await insertNewLeads(deps.db, leads, startedAt);
  const sinceText = since ? `desde ${since.toISOString()}` : "todo lo que guarda Meta";
  const formsText = newForms.length > 0 ? ` Formularios nuevos: ${newForms.join(", ")}.` : "";
  return {
    newLeads,
    forms: forms.length,
    detail: `${String(newLeads)} nuevos de ${String(forms.length)} formularios (${sinceText}).${formsText}`,
  };
}

function requireClient(deps: SyncDeps): GraphClient {
  if (deps.token === undefined || deps.token.trim() === "") {
    throw new Error("Falta el token de Meta: hay que cargarlo como secreto META_TOKEN de la app en el App Portal.");
  }
  return { token: deps.token.trim(), fetch: deps.fetch };
}

/** 48 h before the last good run; null (everything Meta keeps) on the very first run. */
async function syncWindowStart(db: D1Database): Promise<Date | null> {
  const row = await db.prepare("SELECT MAX(started_at) AS last FROM sync_runs WHERE status = 'ok'").first();
  const last = row === null ? null : readOptionalString(row, "last", "last good sync");
  return last === null ? null : new Date(Date.parse(last) - OVERLAP_MS);
}

async function collectLeads(
  client: GraphClient,
  forms: LeadForm[],
  { since, cohorts }: { since: Date | null; cohorts: Cohort[] },
): Promise<Lead[]> {
  const perForm = await Promise.all(forms.map(async (form) => ({ form, leads: await listLeads(client, form, since) })));
  return perForm.flatMap(({ form, leads }) =>
    leads
      .filter((lead) => !isTestLead(lead, readAnswers(lead)))
      .map((lead) => buildLead(lead, form, cohortFor(argentinaDay(parseMetaTime(lead.createdTime)), cohorts))),
  );
}

/** Remembers every form seen; returns the names of those seen for the first time (none on the first run). */
async function recordForms(db: D1Database, forms: LeadForm[], seenAt: string): Promise<string[]> {
  const known = await db.prepare("SELECT form_id FROM lead_forms").all();
  const knownIds = new Set(known.results.map((row) => readString(row, "form_id", "lead_forms row")));
  const upsert =
    "INSERT INTO lead_forms (form_id, name, page_name, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT (form_id) DO UPDATE SET name = excluded.name, status = excluded.status, last_seen_at = excluded.last_seen_at";
  await db.batch(
    forms.map((form) => db.prepare(upsert).bind(form.id, form.name, form.pageName, form.status, seenAt, seenAt)),
  );
  if (knownIds.size === 0) return [];
  return forms.filter((form) => !knownIds.has(form.id)).map((form) => form.name);
}

async function recordRun(db: D1Database, run: Omit<SyncRun, "id">): Promise<SyncRun> {
  const row = await db
    .prepare(
      "INSERT INTO sync_runs (started_at, finished_at, trigger, status, new_leads, forms, detail) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(run.startedAt, run.finishedAt, run.trigger, run.status, run.newLeads, run.forms, run.detail)
    .first();
  if (row === null) throw new Error("sync_runs insert returned no id");
  return { id: readNumber(row, "id", "sync_runs insert"), ...run };
}

export async function listSyncRuns(db: D1Database, limit: number): Promise<SyncRun[]> {
  const { results } = await db.prepare("SELECT * FROM sync_runs ORDER BY id DESC LIMIT ?").bind(limit).all();
  return results.map((row) => {
    const what = `sync_runs row ${String(row.id)}`;
    return {
      id: readNumber(row, "id", what),
      startedAt: readString(row, "started_at", what),
      finishedAt: readString(row, "finished_at", what),
      trigger: readChoice(SYNC_TRIGGERS, readString(row, "trigger", what), what),
      status: readChoice(SYNC_STATUSES, readString(row, "status", what), what),
      newLeads: readNumber(row, "new_leads", what),
      forms: readNumber(row, "forms", what),
      detail: readString(row, "detail", what),
    };
  });
}

export interface KnownForm {
  name: string;
  pageName: string;
  status: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export async function listKnownForms(db: D1Database): Promise<KnownForm[]> {
  const { results } = await db.prepare("SELECT * FROM lead_forms ORDER BY first_seen_at DESC").all();
  return results.map((row) => ({
    name: readString(row, "name", "lead_forms row"),
    pageName: readString(row, "page_name", "lead_forms row"),
    status: readString(row, "status", "lead_forms row"),
    firstSeenAt: readString(row, "first_seen_at", "lead_forms row"),
    lastSeenAt: readString(row, "last_seen_at", "lead_forms row"),
  }));
}

function readChoice<Choice extends string>(choices: readonly Choice[], value: string, what: string): Choice {
  const match = choices.find((choice) => choice === value);
  if (match === undefined) throw new Error(`${what}: unexpected value "${value}"`);
  return match;
}
