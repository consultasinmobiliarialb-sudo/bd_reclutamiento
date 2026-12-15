import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { listLeads } from "../src/leads";
import { listKnownForms, listSyncRuns, runSync, type SyncDeps } from "../src/sync";
import { type FakeMeta, fakeMetaFetch, META_TOKEN, metaLead, sampleMeta } from "./helpers";

const NOW = new Date("2026-12-15T15:00:00Z");
const ALL = { cohorte: null, search: null };

function deps(meta: FakeMeta, overrides: Partial<SyncDeps> = {}, requests: string[] = []): SyncDeps {
  return { db: env.DB, token: META_TOKEN, fetch: fakeMetaFetch(meta, requests), now: () => NOW, ...overrides };
}

beforeEach(async () => {
  await env.DB.batch(["leads", "lead_forms", "sync_runs"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
});

describe("runSync", () => {
  it("brings every lead of the recruitment forms, with its cohort by the day in Argentina", async () => {
    const run = await runSync(deps(sampleMeta()), "automatica");
    expect(run).toMatchObject({ status: "ok", newLeads: 2, forms: 1 });
    const leads = await listLeads(env.DB, ALL);
    expect(leads.map((lead) => [lead.leadId, lead.answers.nombre, lead.cohorte, lead.estado])).toEqual([
      ["1001", "Ana Pérez", "AG - 022027", "01. Postulado"],
      ["1002", "Bruno Díaz", "AG - 112026", "01. Postulado"],
    ]);
    expect(leads[0]?.answers).toMatchObject({ telefono: "+5491155550001", localidad: "Pilar" });
  });

  it("never duplicates a lead and looks 48 h before the last good run", async () => {
    const requests: string[] = [];
    await runSync(deps(sampleMeta()), "automatica");
    const second = await runSync(deps(sampleMeta(), {}, requests), "automatica");
    expect(second.newLeads).toBe(0);
    expect(await listLeads(env.DB, ALL)).toHaveLength(2);
    const leadsRequest = new URL(requests.find((url) => url.includes("/form-1/leads")) ?? "missing");
    const filtering: unknown = JSON.parse(leadsRequest.searchParams.get("filtering") ?? "[]");
    expect(filtering).toEqual([
      { field: "time_created", operator: "GREATER_THAN", value: (NOW.getTime() - 48 * 3600 * 1000) / 1000 },
    ]);
  });

  it("skips Meta's test leads", async () => {
    const meta = sampleMeta();
    meta.leadsByForm["form-1"] = [
      metaLead("2001", "2026-12-10T12:00:00+0000", { full_name: "<test lead: dummy data for full_name>" }),
    ];
    expect((await runSync(deps(meta), "manual")).newLeads).toBe(0);
  });

  it("names a recruitment form seen for the first time", async () => {
    await runSync(deps(sampleMeta()), "automatica");
    const meta = sampleMeta();
    meta.formsByPage["page-1"]?.push({ id: "form-2", name: "Reclutamiento 2027", status: "ACTIVE" });
    const run = await runSync(deps(meta), "automatica");
    expect(run.detail).toContain("Formularios nuevos: Reclutamiento 2027");
    expect((await listKnownForms(env.DB)).map((form) => form.name).sort()).toEqual([
      "Reclutamiento 2027",
      "Reclutamiento agentes",
    ]);
  });

  it.each([
    [{ token: undefined }, sampleMeta(), /META_TOKEN/],
    [{}, { ...sampleMeta(), error: { code: 190, message: "Session has expired" } }, /venció o fue revocado/],
    [{}, { ...sampleMeta(), formsByPage: {} }, /ningún formulario con "reclut"/],
  ])("records a failed run with a message that says what to fix (%#)", async (overrides, meta, message) => {
    const run = await runSync(deps(meta, overrides), "automatica");
    expect(run.status).toBe("error");
    expect(run.detail).toMatch(message);
    expect((await listSyncRuns(env.DB, 5)).map((saved) => saved.status)).toEqual(["error"]);
  });
});
