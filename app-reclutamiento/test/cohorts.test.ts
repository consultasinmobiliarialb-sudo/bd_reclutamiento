import { describe, expect, it } from "vitest";
import { BadRequestError } from "../src/app-errors";
import { type Cohort, cohortFor, parseCohortForm, staleCohort } from "../src/cohorts";

const COHORTS: Cohort[] = [
  { startsOn: "2026-07-31", name: "AG - 112026" },
  { startsOn: "2026-12-01", name: "AG - 022027" },
];

describe("cohorts", () => {
  it.each([
    ["2026-07-30", null],
    ["2026-07-31", "AG - 112026"],
    ["2026-11-30", "AG - 112026"],
    ["2026-12-01", "AG - 022027"],
  ])("an application on %s belongs to %s", (day, cohort) => {
    expect(cohortFor(day, COHORTS)).toBe(cohort);
  });

  it("warns only when the newest cohort is older than 120 days", () => {
    expect(staleCohort(COHORTS, "2027-03-31")).toBeNull();
    expect(staleCohort(COHORTS, "2027-04-01")).toEqual(COHORTS[1]);
    expect(staleCohort([], "2027-04-01")).toBeNull();
  });

  it("reads the add-cohort form", () => {
    expect(parseCohortForm({ startsOn: "01/03/2027", name: " AG - 052027 " })).toEqual({
      startsOn: "2027-03-01",
      name: "AG - 052027",
    });
  });

  it.each([{ startsOn: "marzo", name: "AG" }, { startsOn: "01/03/2027", name: " " }, { name: "AG" }])(
    "rejects %j",
    (body) => {
      expect(() => parseCohortForm(body)).toThrow(BadRequestError);
    },
  );
});
