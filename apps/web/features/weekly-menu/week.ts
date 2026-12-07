import { addWeeks, getISOWeek, startOfISOWeek } from "date-fns";

import { dateKey, parseDateKey } from "@norish/shared/lib/helpers";

/** The Monday (`YYYY-MM-DD`) of the ISO week containing the given day. */
export function weekStartOf(day: string): string {
  return dateKey(startOfISOWeek(parseDateKey(day)));
}

/** The Monday `delta` weeks from the given Monday. */
export function shiftWeek(weekStart: string, delta: number): string {
  return dateKey(addWeeks(parseDateKey(weekStart), delta));
}

export function isoWeekNumber(weekStart: string): number {
  return getISOWeek(parseDateKey(weekStart));
}

/** The week's Sunday, for the range label. */
export function weekEnd(weekStart: string): string {
  const d = parseDateKey(weekStart);

  d.setDate(d.getDate() + 6);

  return dateKey(d);
}
