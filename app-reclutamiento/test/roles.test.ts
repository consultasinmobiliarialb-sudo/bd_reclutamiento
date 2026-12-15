import { describe, expect, it } from "vitest";
import { declaredFeatures, featuresForRoles, parseRolesFile, ROLES } from "../src/lib/roles";

const valid = () => ({
  dev_superuser_role: "admin",
  roles: { admin: { description: "a", features: ["*"] }, viewer: { description: "v", features: ["items.read"] } },
});

describe("roles", () => {
  it("parses the shipped roles.json", () => {
    expect(ROLES.dev_superuser_role).toBe("admin");
    expect(Object.keys(ROLES.roles)).toHaveLength(3);
  });

  it("rejects a dev_superuser_role that is not a role", () => {
    expect(() => parseRolesFile({ ...valid(), dev_superuser_role: "ghost" })).toThrow(/dev_superuser_role/);
  });

  it("rejects a bad feature key", () => {
    const v = valid();
    v.roles.viewer.features = ["Items Read"];
    expect(() => parseRolesFile(v)).toThrow(/viewer/);
  });

  it("rejects an empty roles object", () => {
    expect(() => parseRolesFile({ dev_superuser_role: "admin", roles: {} })).toThrow(/roles/);
  });

  it("featuresForRoles unions and sorts", () => {
    expect(featuresForRoles(["consulta", "reclutador"], ROLES)).toEqual([
      "cohortes.editar",
      "postulantes.exportar",
      "postulantes.ver",
      "sync.ejecutar",
    ]);
  });

  it("featuresForRoles keeps *", () => {
    expect(featuresForRoles(["admin"], ROLES)).toEqual(["*"]);
  });

  it("ignores unknown roles", () => {
    expect(featuresForRoles(["ghost"], ROLES)).toEqual([]);
  });

  it("declaredFeatures excludes *", () => {
    const f = declaredFeatures(ROLES);
    expect(f.has("*")).toBe(false);
    expect([...f].sort()).toEqual(["cohortes.editar", "postulantes.exportar", "postulantes.ver", "sync.ejecutar"]);
  });
});
