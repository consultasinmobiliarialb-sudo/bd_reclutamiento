import { argentinaTime, formatDay } from "./argentina-time";
import { ANSWER_FIELDS, type Lead, leadDay } from "./leads";

const HEADER = [
  "Fuente",
  "Cohorte",
  "Fecha postulación",
  "Hora",
  "Estado",
  ...ANSWER_FIELDS,
  "Formulario",
  "Campaña",
  "Anuncio",
  "Plataforma",
  "ID de lead",
];
/** How these leads are labelled in the BD_Candidatos sheet. */
const SOURCE = "Meta ADS";

/** The leads as CSV in the BD_Candidatos column order, with a BOM so Excel and Sheets read the accents. */
export function leadsCsv(leads: Lead[]): string {
  const rows = leads.map((lead) => [
    SOURCE,
    lead.cohorte,
    formatDay(leadDay(lead)),
    argentinaTime(new Date(lead.createdAt)),
    lead.estado,
    ...ANSWER_FIELDS.map((field) => lead.answers[field]),
    lead.formName,
    lead.campaignName,
    lead.adName,
    lead.platform,
    lead.leadId,
  ]);
  return `\uFEFF${[HEADER, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
