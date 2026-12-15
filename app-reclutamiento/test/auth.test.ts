import { Hono } from "hono";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { authMiddleware, can, requireFeature, type AppEnv, type AppUser } from "../src/auth";
import { env } from "cloudflare:workers";
import { isDevMode } from "../src/lib/devmode";
import { AuthError, ConfigError } from "../src/lib/errors";
import { ACCESS_CONFIG_KEY } from "../src/lib/access-config";
import { AUD, makeKeys, putAccessConfig, signToken, testEnv, type TestKeys } from "./helpers";

let keys: TestKeys;
beforeAll(async () => {
  keys = await makeKeys();
});

function identityFetch(groups: string[], email = "alice@example.com") {
  return vi.fn(async () => Response.json({ email, custom: { groups } }));
}

function buildApp(fetchFn: typeof fetch) {
  const app = new Hono<AppEnv>();
  app.onError((err, c) => {
    if (err instanceof AuthError) return c.text(err.message, err.status);
    if (err instanceof ConfigError) return c.text(err.message, 503);
    return c.text("error", 500);
  });
  app.use("*", authMiddleware({ getKey: keys.getKey, fetch: fetchFn }));
  app.get("/me", (c) => c.json(c.var.user));
  app.get("/write", requireFeature("cohortes.editar"), (c) => c.text("ok"));
  return app;
}

async function req(
  app: Hono<AppEnv>,
  path: string,
  opts: { token?: string | null; env?: Parameters<typeof testEnv>[0] } = {},
) {
  const token = opts.token === undefined ? await signToken(keys.privateKey) : opts.token;
  const headers: Record<string, string> = { Cookie: "CF_Authorization=cookie-jwt" };
  if (token) headers["Cf-Access-Jwt-Assertion"] = token;
  return app.request(`https://app-test.example.workers.dev${path}`, { headers }, testEnv(opts.env));
}

describe("authMiddleware", () => {
  it("accepts a valid JWT and derives roles and features from the KV mapping", async () => {
    await putAccessConfig();
    const res = await req(buildApp(identityFetch(["app-test-editors"]) as unknown as typeof fetch), "/me", {
      token: await signToken(keys.privateKey, { nonce: "n-ok" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      email: "alice@example.com",
      roles: ["reclutador"],
      features: ["cohortes.editar", "postulantes.exportar", "postulantes.ver", "sync.ejecutar"],
      devMode: false,
    });
  });

  it("rejects a token whose aud is not config:access access_aud", async () => {
    await putAccessConfig();
    const token = await signToken(keys.privateKey, { aud: "other-aud" });
    const res = await req(buildApp(identityFetch(["app-test-editors"]) as unknown as typeof fetch), "/me", { token });
    expect(res.status).toBe(403);
    expect(AUD).not.toBe("other-aud");
  });

  it("rejects a missing JWT", async () => {
    await putAccessConfig();
    const res = await req(buildApp(identityFetch([]) as unknown as typeof fetch), "/me", { token: null });
    expect(res.status).toBe(401);
  });

  it("returns 503 when config:access is missing", async () => {
    await env.CONFIG.delete(ACCESS_CONFIG_KEY);
    const res = await req(buildApp(identityFetch([]) as unknown as typeof fetch), "/me");
    expect(res.status).toBe(503);
  });

  it("returns 503 when config:access environment differs from ENVIRONMENT", async () => {
    await putAccessConfig({ environment: "prod" });
    const res = await req(buildApp(identityFetch([]) as unknown as typeof fetch), "/me", {
      env: { ENVIRONMENT: "dev" },
    });
    expect(res.status).toBe(503);
  });

  it("denies a user with no mapped role", async () => {
    await putAccessConfig();
    const token = await signToken(keys.privateKey, { nonce: "n-norole", email: "nobody@example.com" });
    const res = await req(
      buildApp(identityFetch(["unmapped"], "nobody@example.com") as unknown as typeof fetch),
      "/me",
      { token },
    );
    expect(res.status).toBe(403);
  });

  it("requireFeature allows editors and denies viewers", async () => {
    await putAccessConfig();
    const editor = await req(buildApp(identityFetch(["app-test-editors"]) as unknown as typeof fetch), "/write", {
      token: await signToken(keys.privateKey, { nonce: "n-editor" }),
    });
    expect(editor.status).toBe(200);
    const viewer = await req(buildApp(identityFetch(["app-test-viewers"]) as unknown as typeof fetch), "/write", {
      token: await signToken(keys.privateKey, { nonce: "n-viewer" }),
    });
    expect(viewer.status).toBe(403);
  });

  it("requireFeature throws at creation for an undeclared feature", () => {
    expect(() => requireFeature("items.typo")).toThrow(/Unknown feature "items.typo"/);
  });

  it("can() honors *", () => {
    const user: AppUser = { email: "a@b.co", groups: [], roles: ["admin"], features: ["*"], devMode: false };
    expect(can(user, "anything")).toBe(true);
    expect(can({ ...user, features: ["items.read"] }, "items.write")).toBe(false);
  });

  it("uses dev mode only for ENV=dev on localhost", async () => {
    await env.CONFIG.delete(ACCESS_CONFIG_KEY);
    const devVars = { ENV: "dev", DEV_USER_EMAIL: "dev@example.com", DEV_USER_ROLES: " consulta, reclutador ,," };
    const app = buildApp(identityFetch([]) as unknown as typeof fetch);

    const local = await app.request("http://localhost:8787/me", {}, testEnv(devVars));
    expect(local.status).toBe(200);
    expect(await local.json()).toMatchObject({ roles: ["consulta", "reclutador"], devMode: true });

    await putAccessConfig();
    const remote = await app.request("https://app-test.example.workers.dev/me", {}, testEnv(devVars));
    expect(remote.status).toBe(401);

    const noEnv = await app.request("http://localhost:8787/me", {}, testEnv({ ...devVars, ENV: undefined }));
    expect(noEnv.status).toBe(401);
  });

  it("dev mode rejects an unknown DEV_USER_ROLES entry", async () => {
    const app = buildApp(identityFetch([]) as unknown as typeof fetch);
    const res = await app.request(
      "http://localhost:8787/me",
      {},
      testEnv({ ENV: "dev", DEV_USER_EMAIL: "dev@example.com", DEV_USER_ROLES: "ghost" }),
    );
    expect(res.status).toBe(503);
  });
});

describe("isDevMode", () => {
  it("requires ENV=dev and a localhost URL", () => {
    expect(isDevMode({ ENV: "dev" }, "http://localhost:8787/")).toBe(true);
    expect(isDevMode({ ENV: "dev" }, "http://127.0.0.1/")).toBe(true);
    expect(isDevMode({ ENV: "dev" }, "http://[::1]:8787/")).toBe(true);
    expect(isDevMode({ ENV: "dev" }, "https://app-test.example.workers.dev/")).toBe(false);
    expect(isDevMode({ ENV: "dev" }, "https://localhost.evil.com/")).toBe(false);
    expect(isDevMode({ ENV: undefined }, "http://localhost:8787/")).toBe(false);
    expect(isDevMode({ ENV: "prod" }, "http://localhost:8787/")).toBe(false);
  });
});
