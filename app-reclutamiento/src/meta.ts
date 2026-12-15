import {
  type JsonObject,
  readArray,
  readNumber,
  readObject,
  readOptionalBoolean,
  readOptionalString,
  readString,
  readStringList,
} from "./parse";

/** Meta's Graph API, as checked in December 2026 (the Apps Script used the same version). */
export const GRAPH_BASE_URL = "https://graph.facebook.com/v23.0/";
const GRAPH_TIMEOUT_MS = 20_000;
const GRAPH_ATTEMPTS = 3;
const GRAPH_RETRY_DELAY_MS = 1_500;
/** Stops a runaway "next page" chain; 200 pages of 500 leads is far beyond one form's 90 days. */
const MAX_PAGES = 200;
/** Only forms whose name says "reclut" are synced, so a new recruitment form is picked up by itself. */
export const RECRUITMENT_FORM_NAME = /reclut/i;

export interface GraphClient {
  token: string;
  fetch: typeof fetch;
}

export interface LeadForm {
  id: string;
  name: string;
  status: string;
  pageName: string;
  pageToken: string;
}

export interface LeadAnswer {
  name: string;
  values: string[];
}

export interface MetaLead {
  id: string;
  createdTime: string;
  formId: string | null;
  adName: string | null;
  campaignName: string | null;
  platform: string | null;
  isOrganic: boolean | null;
  answers: LeadAnswer[];
}

/** Meta answered with an error: the message says what to fix, in the owner's words. */
export class MetaError extends Error {
  override name = "MetaError";
}

const HINT_BY_ERROR_CODE: Record<number, string> = {
  190: "El token de Meta venció o fue revocado: generá uno nuevo y pedí que se cargue como secreto META_TOKEN de la app.",
  10: "Falta un permiso: el token necesita leads_retrieval, pages_show_list, pages_read_engagement y pages_manage_ads, y acceso a clientes potenciales en la página.",
  100: "Falta un permiso o un dato no existe: revisá leads_retrieval, pages_show_list, pages_read_engagement y pages_manage_ads.",
  200: "Falta un permiso: el token necesita leads_retrieval, pages_show_list, pages_read_engagement y pages_manage_ads, y acceso a clientes potenciales en la página.",
};

/** The recruitment forms of every Facebook page the token can see. */
export async function listRecruitmentForms(client: GraphClient): Promise<LeadForm[]> {
  const pages = await listPages(client);
  const formsByPage = await Promise.all(pages.map((page) => listPageForms(client, page)));
  return formsByPage.flat().filter((form) => RECRUITMENT_FORM_NAME.test(form.name));
}

/** The leads of one form created after `since` (all that Meta keeps, 90 days, when since is null). */
export async function listLeads(client: GraphClient, form: LeadForm, since: Date | null): Promise<MetaLead[]> {
  const query: Record<string, string> = {
    fields: "id,created_time,field_data,ad_name,campaign_name,form_id,platform,is_organic",
    limit: "500",
  };
  if (since) {
    const sinceSeconds = Math.floor(since.getTime() / 1000);
    query.filtering = JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: sinceSeconds }]);
  }
  const rows = await readAllPages({ ...client, token: form.pageToken }, `${form.id}/leads`, query);
  return rows.map((row) => parseLead(row, form));
}

interface FacebookPage {
  id: string;
  name: string;
  token: string;
}

async function listPages(client: GraphClient): Promise<FacebookPage[]> {
  const rows = await readAllPages(client, "me/accounts", { fields: "id,name,access_token", limit: "100" });
  if (rows.length > 0) return rows.map(parsePage);
  // A page token (not a user or system user token) sees no accounts: it is the page itself.
  const me = readObject(await graphGet(client, graphUrl("me", { fields: "id,name" })), "Meta me");
  return [{ id: readString(me, "id", "Meta me"), name: readString(me, "name", "Meta me"), token: client.token }];
}

async function listPageForms(client: GraphClient, page: FacebookPage): Promise<LeadForm[]> {
  const query = { fields: "id,name,status", limit: "100" };
  const rows = await readAllPages({ ...client, token: page.token }, `${page.id}/leadgen_forms`, query);
  return rows.map((row) => {
    const form = readObject(row, `Meta form of page ${page.id}`);
    const what = `Meta form of page ${page.id}`;
    return {
      id: readString(form, "id", what),
      name: readString(form, "name", what),
      status: readString(form, "status", what),
      pageName: page.name,
      pageToken: page.token,
    };
  });
}

function parsePage(row: unknown): FacebookPage {
  const page = readObject(row, "Meta page");
  return {
    id: readString(page, "id", "Meta page"),
    name: readString(page, "name", "Meta page"),
    token: readString(page, "access_token", "Meta page"),
  };
}

function parseLead(row: unknown, form: LeadForm): MetaLead {
  const what = `Meta lead of form ${form.id}`;
  const lead = readObject(row, what);
  return {
    id: readString(lead, "id", what),
    createdTime: readString(lead, "created_time", what),
    formId: readOptionalString(lead, "form_id", what),
    adName: readOptionalString(lead, "ad_name", what),
    campaignName: readOptionalString(lead, "campaign_name", what),
    platform: readOptionalString(lead, "platform", what),
    isOrganic: readOptionalBoolean(lead, "is_organic", what),
    answers: readArray(lead.field_data, `${what} field_data`).map((entry) => parseAnswer(entry, what)),
  };
}

function parseAnswer(entry: unknown, what: string): LeadAnswer {
  const answer = readObject(entry, `${what} answer`);
  return { name: readString(answer, "name", `${what} answer`), values: readStringList(answer, "values", what) };
}

async function readAllPages(client: GraphClient, path: string, query: Record<string, string>): Promise<unknown[]> {
  const rows: unknown[] = [];
  let url: string | null = graphUrl(path, query);
  for (let page = 0; url !== null && page < MAX_PAGES; page++) {
    const body = readObject(await graphGet(client, url), `Meta ${path}`);
    rows.push(...readArray(body.data, `Meta ${path} data`));
    url = nextPageUrl(body, path);
  }
  return rows;
}

function nextPageUrl(body: JsonObject, path: string): string | null {
  if (body.paging === undefined) return null;
  return readOptionalString(readObject(body.paging, `Meta ${path} paging`), "next", `Meta ${path} paging`);
}

function graphUrl(path: string, query: Record<string, string>): string {
  return `${GRAPH_BASE_URL}${path}?${new URLSearchParams(query).toString()}`;
}

/** GET with the token in the Authorization header (never in the URL), retrying Meta's passing failures. */
async function graphGet(client: GraphClient, url: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    const response = await client.fetch(url, {
      headers: { Authorization: `Bearer ${client.token}` },
      signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS),
    });
    const body: unknown = await response.json();
    const error = graphError(body);
    if (!error) return body;
    if (!(error.isTransient || response.status >= 500) || attempt >= GRAPH_ATTEMPTS) throw toMetaError(error);
    await new Promise((resolve) => setTimeout(resolve, GRAPH_RETRY_DELAY_MS * attempt));
  }
}

interface GraphErrorBody {
  code: number;
  message: string;
  isTransient: boolean;
}

function graphError(body: unknown): GraphErrorBody | null {
  const object = readObject(body, "Meta answer");
  if (object.error === undefined) return null;
  const error = readObject(object.error, "Meta error");
  return {
    code: readNumber(error, "code", "Meta error"),
    message: readString(error, "message", "Meta error"),
    isTransient: readOptionalBoolean(error, "is_transient", "Meta error") === true,
  };
}

function toMetaError(error: GraphErrorBody): MetaError {
  const hint = HINT_BY_ERROR_CODE[error.code];
  const text = `Meta respondió error ${String(error.code)}: ${error.message}`;
  return new MetaError(hint === undefined ? text : `${text}. ${hint}`);
}
