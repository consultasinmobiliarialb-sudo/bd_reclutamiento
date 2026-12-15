import { describe, expect, it } from "vitest";
import { argentinaDay, argentinaTime, daysBetween, formatArgentinaMoment, parseDay } from "../src/argentina-time";

describe("Argentina time", () => {
  it("a lead at 02:30 UTC applied the previous evening in Argentina", () => {
    const instant = new Date("2026-11-20T02:30:00Z");
    expect(argentinaDay(instant)).toBe("2026-11-19");
    expect(argentinaTime(instant)).toBe("23:30");
    expect(formatArgentinaMoment(instant.toISOString())).toBe("19/11/2026 23:30");
  });

  it.each([
    ["09/01/1987", "1987-01-09"],
    ["1/12/2026", "2026-12-01"],
    ["2026-07-31", "2026-07-31"],
    ["31/02/2026", null],
    ["mañana", null],
  ])("parseDay(%s) → %s", (text, day) => {
    expect(parseDay(text)).toBe(day);
  });

  it("counts days between dates", () => {
    expect(daysBetween("2026-12-01", "2026-12-15")).toBe(14);
  });
});
