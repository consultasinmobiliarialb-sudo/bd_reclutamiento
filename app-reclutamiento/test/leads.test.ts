import { describe, expect, it } from "vitest";
import { classifyQuestion, isTestLead, parseMetaTime, readAnswers } from "../src/leads";
import type { MetaLead } from "../src/meta";

function lead(answers: Record<string, string>): MetaLead {
  return {
    id: "1",
    createdTime: "2026-12-01T10:00:00+0000",
    formId: "form-1",
    adName: null,
    campaignName: null,
    platform: null,
    isOrganic: null,
    answers: Object.entries(answers).map(([name, value]) => ({ name, values: [value] })),
  };
}

describe("classifyQuestion", () => {
  it.each([
    ["full_name", "nombre"],
    ["Nombre y apellido", "nombre"],
    ["phone_number", "telefono"],
    ["Correo electrónico", "email"],
    ["CUIT / CUIL", "cuit"],
    ["DNI", "cuit"],
    ["street_address", "domicilio"],
    ["¿En qué localidad vivís?", "localidad"],
    ["city", "localidad"],
    ["¿Tenés experiencia en ventas?", "experiencia"],
    ["Formación / estudios", "formacion"],
    ["¿Te interesa un modelo de negocio a comisión?", "modelo"],
    ["¿Podés trabajar full time?", "fulltime"],
    ["¿Qué te motiva? ¿Qué te impulsa?", "motor"],
    ["¿A qué te dedicás hoy?", "actividad"],
    ["date_of_birth", "nacimiento"],
    ["Nombre de la campaña", null],
    ["utm_source", null],
    ["¿Cómo nos conociste?", null],
  ])("%s → %s", (question, field) => {
    expect(classifyQuestion(question)).toBe(field);
  });
});

describe("readAnswers", () => {
  it("keeps the first answer per field, cleans the phone and reads the birth date", () => {
    const answers = readAnswers(
      lead({ full_name: "Ana", phone_number: "p:+54911", nombre_completo: "Otra", date_of_birth: "09/01/1987" }),
    );
    expect(answers).toEqual({ nombre: "Ana", telefono: "+54911", nacimiento: "1987-01-09" });
  });

  it("drops empty answers and unfilled templates", () => {
    expect(readAnswers(lead({ full_name: "{{lead.name}}", email: "  " }))).toEqual({});
  });

  it("keeps a birth date it cannot read as written", () => {
    expect(readAnswers(lead({ date_of_birth: "enero 87" }))).toEqual({ nacimiento: "enero 87" });
  });
});

describe("isTestLead", () => {
  it.each([
    [{ full_name: "<test lead: dummy data for full_name>" }, true],
    [{ email: "test@meta.com" }, true],
    [{ full_name: "Ana", email: "ana@example.com" }, false],
  ])("%j → %s", (answers, expected) => {
    const metaLead = lead(answers);
    expect(isTestLead(metaLead, readAnswers(metaLead))).toBe(expected);
  });
});

describe("parseMetaTime", () => {
  it("reads Meta's +0000 offsets", () => {
    expect(parseMetaTime("2026-12-02T14:05:00+0000").toISOString()).toBe("2026-12-02T14:05:00.000Z");
  });

  it("fails loudly on something that is not a date", () => {
    expect(() => parseMetaTime("ayer")).toThrow(/ayer/);
  });
});
