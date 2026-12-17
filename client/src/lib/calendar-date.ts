import { parseISO } from "date-fns";
import type { Payment } from "@shared/schema";

/**
 * Bill due dates and paid dates are calendar days ("the 1st"), but the
 * database stores them as `timestamp without time zone` and the API
 * serializes them as UTC instants. A due date written at UTC midnight
 * ("2027-01-01T00:00:00.000Z") renders as Dec 31 in any US timezone, which
 * pushed a Jan 1 mortgage into December's budget and hid the Dec 1 payment
 * from the Dec cycle check.
 *
 * Rows written by different servers/clients land at different hours (UTC
 * midnight from the deployed server, 05:00-06:00 UTC from a US-local
 * client or dev server) but always on the right UTC calendar day. So the
 * UTC date part is the reliable "which day" — this rewrites the timestamp
 * as that day at local midnight, which is what every `parseISO`/`new Date`
 * consumer downstream expects (no `Z`, parsed as local time).
 */
export function toCalendarDateString(value: unknown): string {
  const d = new Date(value as string | number | Date);
  if (Number.isNaN(d.getTime())) return value as string;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T00:00:00.000`;
}

/**
 * Parses a stored calendar-day timestamp (e.g. `bills.endedAt`) to local
 * midnight of that day, so `format()` shows the day that was stored.
 */
export function parseCalendarDate(value: unknown): Date {
  return parseISO(toCalendarDateString(value));
}

/** Returns the payment with `dueDate`/`paidDate` pinned to their calendar day. */
export function normalizePaymentDates<T extends Pick<Payment, "dueDate" | "paidDate">>(payment: T): T {
  return {
    ...payment,
    dueDate: toCalendarDateString(payment.dueDate) as unknown as Payment["dueDate"],
    paidDate: payment.paidDate
      ? (toCalendarDateString(payment.paidDate) as unknown as Payment["paidDate"])
      : payment.paidDate,
  };
}
