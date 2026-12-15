import { argentinaDay, parseDay } from "./argentina-time";
import type { LeadForm, MetaLead } from "./meta";
import { type JsonObject, readNumber, readOptionalString, readString } from "./parse";

/** What the app keeps of each answer, in the order of the BD_Candidatos sheet. */
export const ANSWER_FIELDS = [
  "nombre",
  "telefono",
  "email",
  "cuit",
  "domicilio",
  "localidad",
  "experiencia",
  "formacion",
  "modelo",
  "fulltime",
  "motor",
  "actividad",
  "nacimiento",
] as const;
export type AnswerField = (typeof ANSWER_FIELDS)[number];
export type Answers = Partial<Record<AnswerField, string>>;

/** Every lead enters as "postulado", the first step of the recruitment pipeline. */
export const INITIAL_STATUS = "01. Postulado";

/** First match wins: the order matters (a question about "experiencia" may also mention "actividad"). */
const FIELD_PATTERNS: readonly (readonly [AnswerField, RegExp])[] = [
  ["fulltime", /full_?time/],
  ["modelo", /modelo_de_negocio|comision/],
  ["motor", /motor|impulsa/],
  ["actividad", /dedicas|actividad/],
  ["experiencia", /experiencia/],
  ["formacion", /formacion|estudios/],
  ["localidad", /localidad|ciudad|^city$/],
  ["cuit", /cuit|cuil|^dni|documento/],
  ["domicilio", /domicilio|direccion|street_address|address/],
  ["nacimiento", /nacimiento|date_of_birth|birth/],
  ["email", /email|correo/],
  ["telefono", /phone|telefono|celular/],
  ["nombre", /^full_name$|^nombre/],
];

/** Hidden tracking fields (UTM, campaign name) are never data about the applicant. */
const TRACKING_FIELD = /campana|campaign|utm/;
/** A template value Meta did not fill in, such as "{{campaign.name}}". */
const UNFILLED_TEMPLATE = /^\{\{.*\}\}$/;
const TEST_LEAD_TEXT = /test lead|dummy data/i;
const TEST_LEAD_EMAIL = /^test@meta\.com$/i;

export interface Lead {
  leadId: string;
  createdAt: string;
  formId: string;
  formName: string;
  pageName: string;
  campaignName: string | null;
  adName: string | null;
  platform: string | null;
  isOrganic: boolean | null;
  answers: Answers;
  fieldData: string;
  cohorte: string | null;
  estado: string;
}

/** Lower case, no accents, words joined by "_": how a question's name is compared. */
export function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/** Which field a form question fills, or null when the app does not keep it. */
export function classifyQuestion(question: string): AnswerField | null {
  const key = normalizeKey(question);
  if (TRACKING_FIELD.test(key)) return null;
  const match = FIELD_PATTERNS.find(([, pattern]) => pattern.test(key));
  return match ? match[0] : null;
}

export function readAnswers(lead: MetaLead): Answers {
  const answers: Answers = {};
  for (const answer of lead.answers) {
    const field = classifyQuestion(answer.name);
    const value = answer.values.join(", ").trim();
    if (field && answers[field] === undefined && value !== "" && !UNFILLED_TEMPLATE.test(value)) {
      answers[field] = value;
    }
  }
  if (answers.telefono !== undefined) answers.telefono = answers.telefono.replace(/^p:/, "");
  if (answers.nacimiento !== undefined) answers.nacimiento = parseDay(answers.nacimiento) ?? answers.nacimiento;
  return answers;
}

/** Leads Meta creates when someone tests a form: never real applicants. */
export function isTestLead(lead: MetaLead, answers: Answers): boolean {
  return (
    TEST_LEAD_TEXT.test(JSON.stringify(lead.answers)) ||
    (answers.email !== undefined && TEST_LEAD_EMAIL.test(answers.email))
  );
}

/** Meta writes times as 2026-12-15T10:20:30+0000; JavaScript wants +00:00. */
export function parseMetaTime(text: string): Date {
  const instant = new Date(text.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  if (Number.isNaN(instant.getTime())) throw new Error(`Meta lead created_time is not a date: "${text}"`);
  return instant;
}

export function buildLead(lead: MetaLead, form: LeadForm, cohorte: string | null): Lead {
  return {
    leadId: lead.id,
    createdAt: parseMetaTime(lead.createdTime).toISOString(),
    formId: lead.formId ?? form.id,
    formName: form.name,
    pageName: form.pageName,
    campaignName: lead.campaignName,
    adName: lead.adName,
    platform: lead.platform,
    isOrganic: lead.isOrganic,
    answers: readAnswers(lead),
    fieldData: JSON.stringify(lead.answers),
    cohorte,
    estado: INITIAL_STATUS,
  };
}

/** Adds the leads not stored yet (by Meta's lead id); returns how many were new. */
export async function insertNewLeads(db: D1Database, leads: Lead[], syncedAt: string): Promise<number> {
  if (leads.length === 0) return 0;
  const columns = ["lead_id", "created_at", "form_id", "form_name", "page_name", "campaign_name", "ad_name"];
  const allColumns = [...columns, "platform", "is_organic", ...ANSWER_FIELDS, "field_data", "cohorte", "estado"];
  const placeholders = [...allColumns, "synced_at"].map(() => "?").join(", ");
  const sql = `INSERT OR IGNORE INTO leads (${allColumns.join(", ")}, synced_at) VALUES (${placeholders})`;
  const statements = leads.map((lead) => db.prepare(sql).bind(...leadValues(lead), syncedAt));
  const results = await db.batch(statements);
  return results.reduce((total, result) => total + result.meta.changes, 0);
}

function leadValues(lead: Lead): (string | number | null)[] {
  const organic = lead.isOrganic === null ? null : Number(lead.isOrganic);
  return [
    lead.leadId,
    lead.createdAt,
    lead.formId,
    lead.formName,
    lead.pageName,
    lead.campaignName,
    lead.adName,
    lead.platform,
    organic,
    ...ANSWER_FIELDS.map((field) => lead.answers[field] ?? null),
    lead.fieldData,
    lead.cohorte,
    lead.estado,
  ];
}

export interface LeadFilter {
  cohorte: string | null;
  search: string | null;
}

/** Newest first. */
export async function listLeads(db: D1Database, filter: LeadFilter): Promise<Lead[]> {
  const conditions: string[] = [];
  const values: string[] = [];
  if (filter.cohorte !== null) {
    conditions.push("cohorte = ?");
    values.push(filter.cohorte);
  }
  if (filter.search !== null) {
    const pattern = `%${filter.search}%`;
    conditions.push("(nombre LIKE ? OR email LIKE ? OR telefono LIKE ? OR cuit LIKE ?)");
    values.push(pattern, pattern, pattern, pattern);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const { results } = await db
    .prepare(`SELECT * FROM leads ${where} ORDER BY created_at DESC`)
    .bind(...values)
    .all();
  return results.map(parseLeadRow);
}

export async function countLeads(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS total FROM leads").first();
  return readNumber(rowObject(row), "total", "leads count");
}

function parseLeadRow(row: JsonObject): Lead {
  const what = `leads row ${String(row.lead_id)}`;
  const answers: Answers = {};
  for (const field of ANSWER_FIELDS) {
    const value = readOptionalString(row, field, what);
    if (value !== null) answers[field] = value;
  }
  const organic = row.is_organic === null ? null : readNumber(row, "is_organic", what) === 1;
  return {
    leadId: readString(row, "lead_id", what),
    createdAt: readString(row, "created_at", what),
    formId: readString(row, "form_id", what),
    formName: readString(row, "form_name", what),
    pageName: readString(row, "page_name", what),
    campaignName: readOptionalString(row, "campaign_name", what),
    adName: readOptionalString(row, "ad_name", what),
    platform: readOptionalString(row, "platform", what),
    isOrganic: organic,
    answers,
    fieldData: readString(row, "field_data", what),
    cohorte: readOptionalString(row, "cohorte", what),
    estado: readString(row, "estado", what),
  };
}

function rowObject(row: Record<string, unknown> | null): JsonObject {
  if (row === null) throw new Error("D1 returned no row for an aggregate query");
  return row;
}

/** The day a lead applied, in Argentina. */
export function leadDay(lead: Lead): string {
  return argentinaDay(new Date(lead.createdAt));
}
