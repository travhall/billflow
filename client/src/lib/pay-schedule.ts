import { format } from "date-fns";
import type { PaySchedule } from "@shared/schema";
import { getPaydaysInMonth, type PayScheduleInput } from "@shared/date-utils";
import { parseCalendarDate } from "./calendar-date";

export function toScheduleInput(schedule: PaySchedule): PayScheduleInput {
  if (schedule.type === "monthly") {
    return { type: "monthly", daysOfMonth: schedule.daysOfMonth ?? [] };
  }
  return {
    type: "interval",
    anchorDate: parseCalendarDate(schedule.anchorDate),
    intervalDays: schedule.intervalDays ?? 14,
  };
}

/** Paydays in a "yyyy-MM" month; none without a saved schedule. */
export function paydaysFor(schedule: PaySchedule | null | undefined, month: string): Date[] {
  if (!schedule) return [];
  const [year, monthNumber] = month.split("-").map(Number);
  return getPaydaysInMonth(toScheduleInput(schedule), year, monthNumber - 1);
}

/**
 * "unset" means the server answered that there is no schedule. A request that
 * failed or hasn't returned must not offer to add one: saving would overwrite.
 */
export function scheduleStatus(data: PaySchedule | null | undefined, isError: boolean): "loading" | "failed" | "unset" | "set" {
  if (data) return "set";
  if (data === null) return "unset";
  return isError ? "failed" : "loading";
}

function ordinal(n: number): string {
  const suffix = ["th", "st", "nd", "rd"][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10];
  return `${n}${suffix}`;
}

export function describeSchedule(schedule: PaySchedule): string {
  if (schedule.type === "monthly") {
    return `Every ${(schedule.daysOfMonth ?? []).map(ordinal).join(" and ")} of the month`;
  }
  const anchor = format(parseCalendarDate(schedule.anchorDate), "MMM d");
  return `Every ${schedule.intervalDays} days, starting ${anchor}`;
}
