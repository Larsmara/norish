/** Weekly planning links to one week's dinners; the dashboard opens their editor on it. */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@testing-library/jest-dom";

import { DinnerSection } from "./dinner-section";

let search = "";
let preferences: Record<string, string> = {};

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
vi.mock("@norish/shared-react/reader", () => ({
  useDevicePreference: (key: string) => [preferences[key]],
}));
vi.mock("@/components/dashboard/today/todays-meals", () => ({
  default: () => <p>today</p>,
}));
vi.mock("./weekly-dinners", () => ({
  default: ({ initialWeek }: { initialWeek?: string }) => <p>week {initialWeek ?? "current"}</p>,
}));

describe("dashboard dinner section", () => {
  beforeEach(() => {
    search = "";
    preferences = { dinnerViewMode: "daily", todaySectionVisibility: "always" };
  });

  it("follows the device preference without a requested week", () => {
    render(<DinnerSection />);

    expect(screen.getByText("today")).toBeInTheDocument();
  });

  it.each([
    { dinnerViewMode: "daily", todaySectionVisibility: "always" },
    { dinnerViewMode: "weekly", todaySectionVisibility: "hidden" },
  ])("opens the requested week's editor whatever the preference is: %o", (chosen) => {
    preferences = chosen;
    search = "week=2027-03-01";
    render(<DinnerSection />);

    expect(screen.getByText("week 2027-03-01")).toBeInTheDocument();
  });

  it.each(["soon", "2027-02-31", "NaN-NaN-NaN"])("ignores %s, which is no date", (week) => {
    search = `week=${week}`;
    render(<DinnerSection />);

    expect(screen.getByText("today")).toBeInTheDocument();
  });
});
