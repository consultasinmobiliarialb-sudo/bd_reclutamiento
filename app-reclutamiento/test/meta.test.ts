import { describe, expect, it } from "vitest";
import { listRecruitmentForms } from "../src/meta";
import { fakeMetaFetch, META_TOKEN, sampleMeta } from "./helpers";

describe("Meta client", () => {
  it("lists only the forms whose name says reclut, using each page's own token", async () => {
    const forms = await listRecruitmentForms({ token: META_TOKEN, fetch: fakeMetaFetch(sampleMeta()) });
    expect(forms).toEqual([
      {
        id: "form-1",
        name: "Reclutamiento agentes",
        status: "ACTIVE",
        pageName: "Landriani Blenkmann",
        pageToken: "page-token-1",
      },
    ]);
  });

  it("sends the token in a header, never in the address", async () => {
    const requests: string[] = [];
    await listRecruitmentForms({ token: META_TOKEN, fetch: fakeMetaFetch(sampleMeta(), requests) });
    expect(requests.some((url) => url.includes(META_TOKEN) || url.includes("page-token-1"))).toBe(false);
  });
});
