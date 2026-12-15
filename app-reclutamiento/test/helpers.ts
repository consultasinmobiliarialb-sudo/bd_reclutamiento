import { env } from "cloudflare:workers";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";
import type { Env } from "../src/env";
import { ACCESS_CONFIG_KEY, type AccessConfig } from "../src/lib/access-config";

export const TEAM = "test-team.cloudflareaccess.com";
export const AUD = "test-app-aud";

/** Template env on top of the test CONFIG binding: ENVIRONMENT=dev, dev mode off. */
export function testEnv(overrides: Partial<Env> = {}): Env {
  return {
    ...env,
    ENVIRONMENT: "dev",
    ENV: undefined,
    DEV_USER_EMAIL: undefined,
    DEV_USER_ROLES: undefined,
    ...overrides,
  };
}

export interface TestKeys {
  privateKey: CryptoKey;
  getKey: JWTVerifyGetKey;
}

export async function makeKeys(kid = "test-kid"): Promise<TestKeys> {
  const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" };
  return { privateKey, getKey: createLocalJWKSet({ keys: [jwk] }) };
}

export interface TokenOptions {
  iss?: string;
  aud?: string | string[];
  exp?: number | string;
  email?: string;
  sub?: string;
  nonce?: string;
  kid?: string;
}

export async function signToken(privateKey: CryptoKey, opts: TokenOptions = {}): Promise<string> {
  return new SignJWT({ email: opts.email ?? "alice@example.com", identity_nonce: opts.nonce ?? "nonce-1" })
    .setProtectedHeader({ alg: "RS256", kid: opts.kid ?? "test-kid" })
    .setIssuer(opts.iss ?? `https://${TEAM}`)
    .setAudience(opts.aud ?? [AUD])
    .setSubject(opts.sub ?? "user-uuid-1")
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m")
    .sign(privateKey);
}

export function accessConfig(overrides: Partial<AccessConfig> = {}): AccessConfig {
  return {
    version: 1,
    updated_at: "2026-11-27T00:00:00Z",
    access_aud: AUD,
    team_domain: TEAM,
    environment: "dev",
    groups: { "app-test-editors": "reclutador", "app-test-viewers": "viewer" },
    emails: { "boss@example.com": "admin" },
    ...overrides,
  };
}

export async function putAccessConfig(overrides: Partial<AccessConfig> = {}): Promise<void> {
  await env.CONFIG.put(ACCESS_CONFIG_KEY, JSON.stringify(accessConfig(overrides)));
}

/** A Meta Graph API stand-in: pages, their forms and each form's leads (served one lead per page, to exercise paging). */
export interface FakeMeta {
  pages: { id: string; name: string; token: string }[];
  formsByPage: Record<string, { id: string; name: string; status: string }[]>;
  leadsByForm: Record<string, MetaLeadJson[]>;
  error?: { code: number; message: string };
}

export interface MetaLeadJson {
  id: string;
  created_time: string;
  form_id?: string;
  campaign_name?: string;
  ad_name?: string;
  platform?: string;
  is_organic?: boolean;
  field_data: { name: string; values: string[] }[];
}

export const META_TOKEN = "test-meta-token";

export function metaLead(id: string, createdTime: string, answers: Record<string, string>): MetaLeadJson {
  return {
    id,
    created_time: createdTime,
    platform: "ig",
    is_organic: false,
    campaign_name: "Reclutamiento verano",
    field_data: Object.entries(answers).map(([name, value]) => ({ name, values: [value] })),
  };
}

export function sampleMeta(): FakeMeta {
  return {
    pages: [{ id: "page-1", name: "Landriani Blenkmann", token: "page-token-1" }],
    formsByPage: {
      "page-1": [
        { id: "form-1", name: "Reclutamiento agentes", status: "ACTIVE" },
        { id: "form-9", name: "Tasaciones", status: "ACTIVE" },
      ],
    },
    leadsByForm: {
      "form-1": [
        metaLead("1001", "2026-12-02T14:05:00+0000", {
          full_name: "Ana Pérez",
          phone_number: "p:+5491155550001",
          email: "ana@example.com",
          "¿En qué localidad vivís?": "Pilar",
        }),
        metaLead("1002", "2026-11-20T02:30:00+0000", { full_name: "Bruno Díaz", email: "bruno@example.com" }),
      ],
      "form-9": [metaLead("9001", "2026-12-03T10:00:00+0000", { full_name: "No es postulante" })],
    },
  };
}

function metaPath(url: URL): string {
  return url.pathname.replace(/^\/v\d+\.\d+\//, "");
}

function metaRows(meta: FakeMeta, path: string, url: URL): unknown[] {
  if (path === "me/accounts")
    return meta.pages.map((page) => ({ id: page.id, name: page.name, access_token: page.token }));
  const [id = "", edge] = path.split("/");
  if (edge === "leadgen_forms") return meta.formsByPage[id] ?? [];
  const since = sinceSeconds(url);
  return (meta.leadsByForm[id] ?? []).filter(
    (lead) => Date.parse(lead.created_time.replace(/(\d\d)(\d\d)$/, "$1:$2")) / 1000 > since,
  );
}

function sinceSeconds(url: URL): number {
  const filtering = url.searchParams.get("filtering");
  if (filtering === null) return 0;
  const [rule] = JSON.parse(filtering) as { value: number }[];
  return rule?.value ?? 0;
}

/** fetch for the app's Meta client; records every URL it was asked for. */
export function fakeMetaFetch(meta: FakeMeta, requests: string[] = []): typeof fetch {
  return async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    requests.push(url.toString());
    if (meta.error) return Response.json({ error: { ...meta.error, type: "OAuthException" } }, { status: 400 });
    const rows = metaRows(meta, metaPath(url), url);
    const offset = Number(url.searchParams.get("after") ?? "0");
    const body: Record<string, unknown> = { data: rows.slice(offset, offset + 1) };
    if (offset + 1 < rows.length) {
      const next = new URL(url);
      next.searchParams.set("after", String(offset + 1));
      body.paging = { next: next.toString() };
    }
    return Response.json(body);
  };
}
