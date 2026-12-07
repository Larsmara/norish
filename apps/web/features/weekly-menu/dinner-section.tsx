"use client";

import TodaysMeals from "@/components/dashboard/today/todays-meals";

import { useDevicePreference } from "@norish/shared-react/reader";

import WeeklyDinners from "./weekly-dinners";

/** Downstream: today's meals (upstream) or the weekly dinners, per the Device Preference. */
export function DinnerSection() {
  const [mode] = useDevicePreference("dinnerViewMode");
  const [visibility] = useDevicePreference("todaySectionVisibility");

  if (mode === "daily") return <TodaysMeals />;
  // Hidden hides the section in either mode; planned counts as always in weekly mode.
  if (visibility === "hidden") return null;

  return <WeeklyDinners />;
}
