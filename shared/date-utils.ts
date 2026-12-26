export type PayScheduleInput =
  | { type: "interval"; anchorDate: Date; intervalDays: number }
  | { type: "monthly"; daysOfMonth: number[] };

/**
 * Computes every payday occurrence that falls within the given month
 * (0-indexed, matching `Date#getMonth`).
 *
 * "interval" schedules recur every N days from a confirmed anchor date
 * (e.g. every-other-Friday) — paydays are anchorDate + n * intervalDays
 * for any integer n, so this walks both directions from the anchor
 * rather than assuming the anchor precedes the target month.
 *
 * "monthly" schedules recur on fixed day(s) of every month (e.g. 1st and
 * 15th) — each day is clamped to the month's actual length, same as bill
 * due dates in `getDueDateForMonth`.
 */
export function getPaydaysInMonth(schedule: PayScheduleInput, year: number, month: number): Date[] {
  if (schedule.type === "monthly") {
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
    // A short month can clamp two configured days (30, 31) onto the same one.
    const days = new Set(schedule.daysOfMonth.map((day) => Math.min(day, lastDayOfMonth)));
    return Array.from(days)
      .sort((a, b) => a - b)
      .map((day) => new Date(year, month, day));
  }

  const monthStart = new Date(year, month, 1);
  const monthEnd = new Date(year, month + 1, 1);
  const msPerDay = 24 * 60 * 60 * 1000;
  const intervalMs = schedule.intervalDays * msPerDay;

  const anchor = new Date(schedule.anchorDate.getFullYear(), schedule.anchorDate.getMonth(), schedule.anchorDate.getDate());

  // Jump close to monthStart in one step, then walk day-by-day to land
  // exactly on the schedule's cadence (avoids drift from a naive
  // ms-based jump across DST transitions).
  const roughSteps = Math.floor((monthStart.getTime() - anchor.getTime()) / intervalMs) - 1;
  let candidate = new Date(anchor);
  candidate.setDate(candidate.getDate() + roughSteps * schedule.intervalDays);
  while (candidate.getTime() < monthStart.getTime()) {
    candidate = new Date(candidate);
    candidate.setDate(candidate.getDate() + schedule.intervalDays);
  }

  const paydays: Date[] = [];
  while (candidate.getTime() < monthEnd.getTime()) {
    paydays.push(new Date(candidate));
    candidate = new Date(candidate);
    candidate.setDate(candidate.getDate() + schedule.intervalDays);
  }

  return paydays;
}

export interface DueDateInput {
  frequency: "monthly" | "yearly";
  dueDay: number;
  dueMonth?: number | null;
  intervalYears?: number | null; // yearly only: recur every N years (null/1 = every year)
  intervalMonths?: number | null; // monthly only: recur every N months (null/1 = every month)
  anchorYear?: number | null; // first occurrence year: paired with intervalYears (yearly) or intervalMonths + dueMonth (monthly)
}

/** Months between occurrences of a monthly bill (1 = every month). */
function monthInterval(bill: Pick<DueDateInput, "frequency" | "intervalMonths">): number {
  if (bill.frequency !== "monthly") return 1;
  return bill.intervalMonths && bill.intervalMonths > 1 ? bill.intervalMonths : 1;
}

/**
 * True for a bill that comes due every single month. False for yearly
 * bills and for monthly bills on a multi-month interval (e.g. every 6
 * months), which only occur in some months.
 */
export function isEveryMonth(bill: Pick<DueDateInput, "frequency" | "intervalMonths">): boolean {
  return bill.frequency === "monthly" && monthInterval(bill) === 1;
}

/** Absolute month number (year * 12 + 0-indexed month), for interval arithmetic. */
function absMonth(year: number, month: number): number {
  return year * 12 + month;
}

/**
 * First occurrence of a multi-month bill as an absolute month, from its
 * dueMonth (1-12) and anchorYear. Null when either is missing, in which
 * case the bill is treated as occurring every month.
 */
function monthAnchor(bill: DueDateInput): number | null {
  if (!bill.dueMonth || !bill.anchorYear) return null;
  return absMonth(bill.anchorYear, bill.dueMonth - 1);
}

/**
 * True when (year, month) is one of a monthly bill's occurrence months.
 * Always true for every-month bills; for an every-N-months bill, only
 * months landing exactly on its first due month + k*N (k >= 0) count.
 */
function isOccurrenceMonth(bill: DueDateInput, year: number, month: number): boolean {
  const interval = monthInterval(bill);
  if (interval <= 1) return true;
  const anchor = monthAnchor(bill);
  if (anchor === null) return true;
  const target = absMonth(year, month);
  return target >= anchor && (target - anchor) % interval === 0;
}

/**
 * True when `year` is one of the bill's occurrence years. Always true for
 * monthly/every-year bills; for a multi-year interval, only years landing
 * exactly on anchorYear + k*intervalYears (k >= 0) count.
 */
function isOccurrenceYear(bill: DueDateInput, year: number): boolean {
  const interval = bill.intervalYears ?? 1;
  if (interval <= 1) return true;
  const anchor = bill.anchorYear ?? year;
  return year >= anchor && (year - anchor) % interval === 0;
}

/**
 * Computes the due date for the billing cycle that contains (or starts
 * at) `referenceDate`. `dueDay` is clamped to the actual number of days
 * in the target month so days 29-31 never overflow into the next month.
 * For a multi-year yearly bill, returns null when `referenceDate`'s year
 * isn't one of the bill's occurrence years; likewise for an every-N-months
 * bill when `referenceDate`'s month isn't one of its occurrence months.
 */
export function getDueDateForMonth(bill: DueDateInput, referenceDate: Date): Date | null {
  const year = referenceDate.getFullYear();

  if (bill.frequency === "monthly") {
    const month = referenceDate.getMonth();
    if (!isOccurrenceMonth(bill, year, month)) return null;
    const lastDayOfMonth = new Date(year, month + 1, 0).getDate();
    const day = Math.min(bill.dueDay, lastDayOfMonth);
    return new Date(year, month, day);
  }

  if (bill.frequency === "yearly" && bill.dueMonth) {
    if (!isOccurrenceYear(bill, year)) return null;
    const targetMonth = bill.dueMonth - 1; // dueMonth is 1-12
    const lastDayOfMonth = new Date(year, targetMonth + 1, 0).getDate();
    const day = Math.min(bill.dueDay, lastDayOfMonth);
    return new Date(year, targetMonth, day);
  }

  return null;
}

/**
 * Like `getDueDateForMonth`, but when `referenceDate` isn't one of the
 * bill's occurrence years (multi-year yearly) or months (every-N-months
 * monthly), walks forward to the bill's next actual occurrence instead of
 * returning null. Used where a
 * "what's the upcoming due date" fallback is needed (e.g. a brand-new
 * bill with no payments yet).
 */
export function getNextOccurrenceDueDate(bill: DueDateInput, referenceDate: Date): Date | null {
  const direct = getDueDateForMonth(bill, referenceDate);
  if (direct) return direct;

  if (bill.frequency === "monthly") {
    const interval = monthInterval(bill);
    const anchor = monthAnchor(bill);
    if (interval <= 1 || anchor === null) return null;
    const reference = absMonth(referenceDate.getFullYear(), referenceDate.getMonth());
    const next = reference < anchor
      ? anchor
      : anchor + Math.ceil((reference - anchor) / interval) * interval;
    return getDueDateForMonth(bill, new Date(Math.floor(next / 12), next % 12, 1));
  }

  if (bill.frequency !== "yearly" || !bill.dueMonth) return null;

  const interval = bill.intervalYears ?? 1;
  const referenceYear = referenceDate.getFullYear();
  const anchor = bill.anchorYear ?? referenceYear;
  const nextOccurrenceYear = referenceYear < anchor
    ? anchor
    : anchor + Math.ceil((referenceYear - anchor) / interval) * interval;

  return getDueDateForMonth(bill, new Date(nextOccurrenceYear, 0, 1));
}

/**
 * Computes the next cycle's due date given the current cycle's due date,
 * the bill's frequency, and its interval (intervalYears for yearly,
 * intervalMonths for monthly). Used when rolling a payment forward.
 *
 * Pass the bill's dueDay so a date clamped by a short month goes back to it
 * (Jan 31, Feb 28, Mar 31) instead of staying on the 28th.
 */
export function getNextCycleDueDate(
  currentDueDate: Date,
  frequency: "monthly" | "yearly",
  intervalYears?: number | null,
  intervalMonths?: number | null,
  dueDay?: number | null,
): Date {
  const wantedDay = dueDay || currentDueDate.getDate();
  if (frequency === "monthly") {
    const year = currentDueDate.getFullYear();
    const step = intervalMonths && intervalMonths > 1 ? intervalMonths : 1;
    const month = currentDueDate.getMonth() + step; // 0-indexed; overflow carries into the next year via new Date
    const nextMonthDate = new Date(year, month, 1);
    const lastDayOfNextMonth = new Date(nextMonthDate.getFullYear(), nextMonthDate.getMonth() + 1, 0).getDate();
    const day = Math.min(wantedDay, lastDayOfNextMonth);
    return new Date(nextMonthDate.getFullYear(), nextMonthDate.getMonth(), day);
  }
  // yearly: Feb 29 -> Feb 28/29 next occurrence year, clamped the same way
  const nextYear = currentDueDate.getFullYear() + (intervalYears && intervalYears > 0 ? intervalYears : 1);
  const lastDayOfMonth = new Date(nextYear, currentDueDate.getMonth() + 1, 0).getDate();
  const day = Math.min(wantedDay, lastDayOfMonth);
  return new Date(nextYear, currentDueDate.getMonth(), day);
}

/**
 * Due and paid dates are calendar days stored as `timestamp without time zone`
 * and read back as UTC instants. Rows were written at different hours (UTC
 * midnight by the deployed server, 05:00-06:00 by a US machine) but always on
 * the right UTC day, so that date part is the day. These convert between a
 * stored value and a local-midnight Date to do calendar arithmetic on.
 */
export function toCalendarDay(stored: Date): Date {
  return new Date(stored.getUTCFullYear(), stored.getUTCMonth(), stored.getUTCDate());
}

export function fromCalendarDay(day: Date): Date {
  return new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()));
}

/** Short human label for a bill's schedule: "Monthly", "Every 6 months", "Yearly", "Every 2 years". */
export function describeFrequency(bill: Pick<DueDateInput, "frequency" | "intervalMonths" | "intervalYears">): string {
  if (bill.frequency === "monthly") {
    const n = monthInterval(bill);
    return n > 1 ? `Every ${n} months` : "Monthly";
  }
  return bill.intervalYears && bill.intervalYears > 1 ? `Every ${bill.intervalYears} years` : "Yearly";
}
