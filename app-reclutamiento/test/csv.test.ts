import { describe, expect, it } from "vitest";
import { leadsCsv } from "../src/csv";
import type { Lead } from "../src/leads";

const LEAD: Lead = {
  leadId: "1001",
  createdAt: "2026-11-20T02:30:00.000Z",
  formId: "form-1",
  formName: "Reclutamiento agentes",
  pageName: "Landriani Blenkmann",
  campaignName: null,
  adName: "Anuncio, versión 2",
  platform: "ig",
  isOrganic: false,
  answers: { nombre: 'Ana "la" Pérez', telefono: "+54911" },
  fieldData: "[]",
  cohorte: "AG - 112026",
  estado: "01. Postulado",
};

describe("leadsCsv", () => {
  it("writes BD_Candidatos columns with the day and time in Argentina, quoting where needed", () => {
    const [header, row] = leadsCsv([LEAD]).replace("﻿", "").split("\r\n");
    expect(header).toBe(
      "Fuente,Cohorte,Fecha postulación,Hora,Estado,nombre,telefono,email,cuit,domicilio,localidad,experiencia,formacion,modelo,fulltime,motor,actividad,nacimiento,Formulario,Campaña,Anuncio,Plataforma,ID de lead",
    );
    expect(row).toBe(
      'Meta ADS,AG - 112026,19/11/2026,23:30,01. Postulado,"Ana ""la"" Pérez",+54911,,,,,,,,,,,,Reclutamiento agentes,,"Anuncio, versión 2",ig,1001',
    );
  });

  it("starts with a byte-order mark so spreadsheets read the accents", () => {
    expect(leadsCsv([]).startsWith("﻿")).toBe(true);
  });
});
