"use client";

import { useSearchParams } from "next/navigation";
import TodaysMeals from "@/components/dashboard/today/todays-meals";

import { useDevicePreference } from "@norish/shared-react/reader";
import { dateKey, parseDateKey } from "@norish/shared/lib/helpers";

import { weekStartOf } from "./week";
import WeeklyDinners from "./weekly-dinners";

/** Downstream: today's meals (upstream) or the weekly dinners, per the Device Preference. */
export function DinnerSection() {
  const [mode] = useDevicePreference("dinnerViewMode");
  const [visibility] = useDevicePreference("todaySectionVisibility");
  const week = useSearchParams().get("week");

  // Weekly planning links to one week's dinners, which shows whatever the preference.
  if (week && /^\d{4}-\d{2}-\d{2}$/.test(week) && dateKey(parseDateKey(week)) === week) {
    return <WeeklyDinners key={week} initialWeek={weekStartOf(week)} />;
  }
  if (mode === "daily") return <TodaysMeals />;
  // Hidden hides the section in either mode; planned counts as always in weekly mode.
  if (visibility === "hidden") return null;

  return <WeeklyDinners />;
}
