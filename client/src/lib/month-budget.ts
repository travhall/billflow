import { isSameMonth, isSameYear, parseISO } from "date-fns";
import { getDueDateForMonth } from "@shared/date-utils";
import type { Bill, Payment } from "@shared/schema";

export type MonthBillItem = {
  bill: Bill;
  /** Future months are never overdue: a bill is either already paid ahead or still to pay. */
  status: "paid" | "pending";
  dueDate: Date;
  amount: string;
  /** Undefined when the payment row for this month doesn't exist yet (projected from the bill's schedule). */
  paymentId: number | undefined;
  projected: boolean;
};

/**
 * Every non-archived bill that comes due in `month`, for previewing a
 * future month's budget. A bill occurs in a month per its schedule
 * (`getDueDateForMonth`: every month, its yearly due month, or an
 * every-N-months occurrence month). When a real payment row already exists
 * for that month — the next cycle's pending row, or one paid ahead — its
 * date, amount and status win; otherwise the due date comes from the
 * schedule and the amount from the bill's default.
 */
export function getBillsForMonth(bills: Bill[], payments: Payment[], month: Date): MonthBillItem[] {
  const items: MonthBillItem[] = [];
  for (const bill of bills) {
    if (bill.archived) continue;
    const scheduled = getDueDateForMonth(bill, month);
    if (!scheduled) continue;
    // getDueDateForMonth answers "this year's occurrence" for yearly bills
    // whatever month it's asked about, so require the month to match.
    if (scheduled.getMonth() !== month.getMonth()) continue;

    const payment = payments.find(p => {
      if (p.billId !== bill.id) return false;
      const due = parseISO(p.dueDate as unknown as string);
      return isSameMonth(due, month) && isSameYear(due, month);
    });

    items.push(
      payment
        ? {
            bill,
            status: payment.status === "paid" ? "paid" : "pending",
            dueDate: parseISO(payment.dueDate as unknown as string),
            amount: payment.amount,
            paymentId: payment.id,
            projected: false,
          }
        : {
            bill,
            status: "pending",
            dueDate: scheduled,
            amount: bill.defaultAmount,
            paymentId: undefined,
            projected: true,
          },
    );
  }
  return items;
}

/**
 * How far ahead the budget view allows paying. Only the next cycle's payment
 * row exists in advance (it's queued when the current cycle is paid), and
 * paying two cycles out invites "which month am I paying?" confusion — so the
 * next month is the limit.
 */
export const MAX_PAY_AHEAD_MONTHS = 1;

/**
 * Whether a row in a future-month view can be paid from there: it must be
 * within the pay-ahead window, still unpaid, and backed by a real payment
 * row (a projected row has nothing to mark paid yet).
 */
export function canPayAhead(
  item: { status: string; projected?: boolean; paymentId: number | undefined },
  monthsAhead: number,
): boolean {
  return (
    monthsAhead >= 1 &&
    monthsAhead <= MAX_PAY_AHEAD_MONTHS &&
    item.status === "pending" &&
    !item.projected &&
    item.paymentId !== undefined
  );
}
