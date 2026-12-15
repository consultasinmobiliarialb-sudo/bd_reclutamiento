import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/index";
import { listCohorts } from "../src/cohorts";
import { listLeads } from "../src/leads";
import { ACCESS_CONFIG_KEY } from "../src/lib/access-config";
import { listSyncRuns } from "../src/sync";
import { messages } from "../src/ui/messages";
import { PATHS } from "../src/ui/paths";
import {
  fakeMetaFetch,
  makeKeys,
  META_TOKEN,
  putAccessConfig,
  sampleMeta,
  signToken,
  testEnv,
  type TestKeys,
} from "./helpers";

let keys: TestKeys;
beforeAll(async () => {
  keys = await makeKeys();
});
beforeEach(async () => {
  await env.DB.batch(["leads", "lead_forms", "sync_runs"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
});

const LOCAL = "http://localhost:8787";
const NOW = new Date("2026-12-15T15:00:00Z");
const dev = (role: string) => ({ ENV: "dev", DEV_USER_EMAIL: "dev@example.com", DEV_USER_ROLES: role, META_TOKEN });

function app() {
  const identity = vi.fn(async () => Response.json({ email: "alice@example.com", custom: { groups: [] } }));
  return createApp(
    { getKey: keys.getKey, fetch: identity as unknown as typeof fetch },
    { fetch: fakeMetaFetch(sampleMeta()), now: () => NOW },
  );
}

function get(role: string, path: string) {
  return app().request(`${LOCAL}${path}`, {}, testEnv(dev(role)));
}

function post(role: string, path: string, fields: Record<string, string> = {}, origin = LOCAL) {
  return app().request(
    `${LOCAL}${path}`,
    {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    },
    testEnv(dev(role)),
  );
}

describe("who may do what", () => {
  it.each([
    ["consulta", "GET", PATHS.leads, 200],
    ["consulta", "GET", PATHS.cohorts, 200],
    ["consulta", "GET", PATHS.sync, 200],
    ["consulta", "GET", PATHS.leadsCsv, 403],
    ["consulta", "POST", PATHS.sync, 403],
    ["consulta", "POST", PATHS.cohorts, 403],
    ["consulta", "POST", PATHS.cohortsRemove, 403],
    ["reclutador", "GET", PATHS.leadsCsv, 200],
    ["reclutador", "POST", PATHS.sync, 303],
    ["admin", "GET", PATHS.leadsCsv, 200],
  ])("%s %s %s → %i", async (role, method, path, status) => {
    const response = method === "GET" ? await get(role, path) : await post(role, path);
    expect(response.status).toBe(status);
  });
});

describe("postulantes", () => {
  it("syncs on demand and lists the leads, newest first", async () => {
    await post("reclutador", PATHS.sync);
    const html = await (await get("consulta", PATHS.leads)).text();
    expect(html.indexOf("Ana Pérez")).toBeLessThan(html.indexOf("Bruno Díaz"));
    expect(html).toContain(messages.leadsCount(2, 2));
    expect(html).toContain(messages.lastSync("15/12/2026 12:00"));
  });

  it("filters by cohort and by text", async () => {
    await post("reclutador", PATHS.sync);
    const byCohort = await (await get("consulta", `${PATHS.leads}?cohorte=AG+-+112026`)).text();
    expect(byCohort).toContain("Bruno Díaz");
    expect(byCohort).not.toContain("Ana Pérez");
    const bySearch = await (await get("consulta", `${PATHS.leads}?q=ana%40example`)).text();
    expect(bySearch).toContain(messages.leadsCount(1, 2));
  });

  it("downloads the filtered leads as CSV", async () => {
    await post("reclutador", PATHS.sync);
    const response = await get("reclutador", `${PATHS.leadsCsv}?cohorte=AG+-+022027`);
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="postulantes-meta-2026-12-15.csv"');
    const lines = (await response.text()).trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Ana Pérez");
  });

  it("shows the last failed sync", async () => {
    await app().request(
      `${LOCAL}${PATHS.sync}`,
      {
        method: "POST",
        headers: { Origin: LOCAL },
      },
      testEnv({ ...dev("reclutador"), META_TOKEN: undefined }),
    );
    const html = await (await get("consulta", PATHS.sync)).text();
    expect(html).toContain("Falta el token de Meta");
    expect((await listSyncRuns(env.DB, 1))[0]?.trigger).toBe("manual");
  });

  it("rejects a cross-origin sync", async () => {
    const response = await post("reclutador", PATHS.sync, {}, "https://evil.example");
    expect(response.status).toBe(403);
    expect(await listLeads(env.DB, { cohorte: null, search: null })).toEqual([]);
  });
});

describe("cohortes", () => {
  it("adds a cohort, renames it and removes it", async () => {
    expect((await post("reclutador", PATHS.cohorts, { startsOn: "01/03/2027", name: "AG - 052027" })).status).toBe(303);
    await post("reclutador", PATHS.cohorts, { startsOn: "2027-03-01", name: "AG - 062027" });
    expect((await listCohorts(env.DB)).at(-1)).toEqual({ startsOn: "2027-03-01", name: "AG - 062027" });
    await post("reclutador", PATHS.cohortsRemove, { startsOn: "2027-03-01" });
    expect((await listCohorts(env.DB)).map((cohort) => cohort.startsOn)).not.toContain("2027-03-01");
  });

  it("answers 400 with the reason for a wrong date", async () => {
    const response = await post("reclutador", PATHS.cohorts, { startsOn: "marzo", name: "AG" });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("dd/mm/aaaa");
  });
});

describe("app shell", () => {
  it("shows the DEV banner in dev and none in prod", async () => {
    expect(await (await get("admin", PATHS.leads)).text()).toContain(messages.devBanner);
    await putAccessConfig({ environment: "prod", emails: { "alice@example.com": "consulta" } });
    const token = await signToken(keys.privateKey, { nonce: "n-prod" });
    const response = await app().request(
      "https://app-test.example.workers.dev/",
      { headers: { "Cf-Access-Jwt-Assertion": token, Cookie: "CF_Authorization=cookie-jwt" } },
      testEnv({ ENVIRONMENT: "prod" }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(messages.devBanner);
  });

  it("returns 404 for an unknown route", async () => {
    const response = await get("consulta", "/nope");
    expect(response.status).toBe(404);
    expect(await response.text()).toContain(messages.notFound);
  });

  it("returns 503 when config:access is missing", async () => {
    await env.CONFIG.delete(ACCESS_CONFIG_KEY);
    const token = await signToken(keys.privateKey);
    const response = await app().request(
      "https://app-test.example.workers.dev/",
      { headers: { "Cf-Access-Jwt-Assertion": token } },
      testEnv(),
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toContain(messages.notConfigured);
  });
});
