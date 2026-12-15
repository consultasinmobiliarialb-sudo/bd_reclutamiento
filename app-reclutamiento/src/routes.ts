import type { Hono } from "hono";

import { argentinaDay, daysBetween } from "./argentina-time";
import { type AppEnv, requireFeature } from "./auth";
import { listCohorts, parseCohortDay, parseCohortForm, removeCohort, saveCohort, staleCohort } from "./cohorts";
import { leadsCsv } from "./csv";
import { countLeads, type LeadFilter, listLeads } from "./leads";
import { listKnownForms, listSyncRuns, runSync, type SyncDeps } from "./sync";
import { CohortsPage, LeadsPage, SyncPage, type SyncStatusNotice } from "./ui/pages";
import { PATHS } from "./ui/paths";

const SYNC_RUNS_SHOWN = 50;

export interface RouteDeps {
  fetch: typeof fetch;
  now: () => Date;
}

/** An empty filter box means "no filter". */
function filterValue(text: string | undefined): string | null {
  const trimmed = text?.trim();
  return trimmed === undefined || trimmed === "" ? null : trimmed;
}

function readLeadFilter(query: (name: string) => string | undefined): LeadFilter {
  return { cohorte: filterValue(query("cohorte")), search: filterValue(query("q")) };
}

async function readSyncStatus(db: D1Database, today: string): Promise<SyncStatusNotice> {
  const [runs, cohorts] = await Promise.all([listSyncRuns(db, SYNC_RUNS_SHOWN), listCohorts(db)]);
  const lastRun = runs.at(0);
  const stale = staleCohort(cohorts, today);
  return {
    lastGood: runs.find((run) => run.status === "ok") ?? null,
    lastFailed: lastRun?.status === "error" ? lastRun : null,
    staleCohort: stale ? { name: stale.name, days: daysBetween(stale.startsOn, today) } : null,
  };
}

function addLeadRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  app.get(PATHS.leads, requireFeature("postulantes.ver"), async (context) => {
    const filter = readLeadFilter((name) => context.req.query(name));
    const db = context.env.DB;
    const [leads, total, cohorts, status] = await Promise.all([
      listLeads(db, filter),
      countLeads(db),
      listCohorts(db),
      readSyncStatus(db, argentinaDay(deps.now())),
    ]);
    const { user, environment } = context.var;
    return context.html(LeadsPage({ user, environment, leads, total, cohorts, filter, status }));
  });

  app.get(PATHS.leadsCsv, requireFeature("postulantes.exportar"), async (context) => {
    const leads = await listLeads(
      context.env.DB,
      readLeadFilter((name) => context.req.query(name)),
    );
    const fileName = `postulantes-meta-${argentinaDay(deps.now())}.csv`;
    return context.body(leadsCsv(leads), 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    });
  });
}

function addCohortRoutes(app: Hono<AppEnv>): void {
  app.get(PATHS.cohorts, requireFeature("postulantes.ver"), async (context) => {
    const { user, environment } = context.var;
    return context.html(CohortsPage({ user, environment, cohorts: await listCohorts(context.env.DB) }));
  });

  app.post(PATHS.cohorts, requireFeature("cohortes.editar"), async (context) => {
    await saveCohort(context.env.DB, parseCohortForm(await context.req.parseBody()));
    return context.redirect(PATHS.cohorts, 303);
  });

  app.post(PATHS.cohortsRemove, requireFeature("cohortes.editar"), async (context) => {
    await removeCohort(context.env.DB, parseCohortDay(await context.req.parseBody()));
    return context.redirect(PATHS.cohorts, 303);
  });
}

function addSyncRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  app.get(PATHS.sync, requireFeature("postulantes.ver"), async (context) => {
    const db = context.env.DB;
    const [runs, forms, status] = await Promise.all([
      listSyncRuns(db, SYNC_RUNS_SHOWN),
      listKnownForms(db),
      readSyncStatus(db, argentinaDay(deps.now())),
    ]);
    const { user, environment } = context.var;
    return context.html(SyncPage({ user, environment, runs, forms, status }));
  });

  app.post(PATHS.sync, requireFeature("sync.ejecutar"), async (context) => {
    const run = await runSync(syncDeps(context.env, deps), "manual");
    console.log(`manual meta sync by ${context.var.user.email}: ${run.status}, ${run.detail}`);
    return context.redirect(PATHS.sync, 303);
  });
}

export function syncDeps(env: AppEnv["Bindings"], deps: RouteDeps): SyncDeps {
  return { db: env.DB, token: env.META_TOKEN, fetch: deps.fetch, now: deps.now };
}

export function addRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  addLeadRoutes(app, deps);
  addCohortRoutes(app);
  addSyncRoutes(app, deps);
}
