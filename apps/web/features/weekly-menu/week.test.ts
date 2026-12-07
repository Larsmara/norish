import { describe, expect, it } from "vitest";

import { isoWeekNumber, shiftWeek, weekEnd, weekStartOf } from "./week";

describe("ISO weeks (Monday to Sunday)", () => {
  it("starts on Monday for any weekday, and Sunday belongs to the week before the next Monday", () => {
    expect(weekStartOf("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(weekStartOf("2026-12-09")).toBe("2026-12-07");
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(weekStartOf("2026-12-14")).toBe("2026-12-14");
  });

  it("ends on the Sunday", () => {
    expect(weekEnd("2026-12-07")).toBe("2026-12-13");
  });

  it("navigates across month and year boundaries", () => {
    expect(shiftWeek("2026-12-28", 1)).toBe("2027-01-04");
    expect(shiftWeek("2027-01-04", -1)).toBe("2026-12-28");
    expect(shiftWeek("2026-12-07", 0)).toBe("2026-12-07");
  });

  it("numbers weeks the ISO way, including a 53-week year and a January week 1 that starts in December", () => {
    expect(isoWeekNumber("2026-12-28")).toBe(53); // 2026 has 53 ISO weeks
    expect(isoWeekNumber("2027-01-04")).toBe(1);
    expect(weekStartOf("2027-01-01")).toBe("2026-12-28"); // Friday in 2026's week 53
    expect(isoWeekNumber("2024-12-30")).toBe(1); // belongs to 2025 week 1
  });

  it("is stable across a daylight-saving change", () => {
    expect(weekStartOf("2026-03-29")).toBe("2026-03-23"); // EU clocks change that Sunday
    expect(shiftWeek("2026-03-23", 1)).toBe("2026-03-30");
  });
});
