import { differenceInCalendarDays, format, parseISO, startOfDay } from "date-fns";
import type { Bill, Payment } from "@shared/schema";
import { DUE_SOON_DAYS } from "./bill-status";
import { sumAmounts } from "./money";

export type HistoryView = "paid" | "upcoming";
export type SortKey = "name" | "due" | "paid" | "amount";
export type Sort = { key: SortKey; dir: "asc" | "desc" };
export type HistoryState = "paid" | "overdue" | "dueSoon" | "pending";

export type HistoryRow = {
  payment: Payment;
  bill: Bill | undefined;
  name: string;
  state: HistoryState;
  due: Date;
  paid: Date | null;
};

export type HistoryGroup = { month: string; label: string; total: number; rows: HistoryRow[] };

export const DEFAULT_SORT: Record<HistoryView, Sort> = {
  paid: { key: "paid", dir: "desc" },
  upcoming: { key: "due", dir: "asc" },
};

const COMPARE: Record<SortKey, (a: HistoryRow, b: HistoryRow) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  due: (a, b) => a.due.getTime() - b.due.getTime(),
  paid: (a, b) => (a.paid?.getTime() ?? 0) - (b.paid?.getTime() ?? 0),
  amount: (a, b) => Number(a.payment.amount) - Number(b.payment.amount),
};

export function historyRows(payments: Payment[], bills: Bill[], view: HistoryView, sort: Sort, today: Date): HistoryRow[] {
  const byId = new Map(bills.map(b => [b.id, b]));
  const now = startOfDay(today);
  const rows: HistoryRow[] = [];

  for (const payment of payments) {
    const bill = byId.get(payment.billId);
    const isPaid = payment.status === "paid" || Boolean(payment.paidDate);
    if (isPaid !== (view === "paid")) continue;
    // Deleting or ending a bill keeps what was paid and drops what wasn't.
    if (!isPaid && bill?.archived) continue;

    const due = parseISO(payment.dueDate as unknown as string);
    const days = differenceInCalendarDays(due, now);
    rows.push({
      payment,
      bill,
      name: bill?.name ?? "Unknown bill",
      state: isPaid ? "paid" : days < 0 ? "overdue" : days <= DUE_SOON_DAYS ? "dueSoon" : "pending",
      due,
      paid: payment.paidDate ? parseISO(payment.paidDate as unknown as string) : null,
    });
  }

  const direction = sort.dir === "asc" ? 1 : -1;
  // Ties fall back to the view's own date order, so equal values don't shuffle.
  const fallback = DEFAULT_SORT[view];
  const fallbackDirection = fallback.dir === "asc" ? 1 : -1;
  return rows.sort((a, b) =>
    COMPARE[sort.key](a, b) * direction || COMPARE[fallback.key](a, b) * fallbackDirection);
}

/** Splits rows already sorted by date into months, keeping their order. */
export function groupByMonth(rows: HistoryRow[], key: "due" | "paid"): HistoryGroup[] {
  const groups = new Map<string, HistoryRow[]>();
  for (const row of rows) {
    const date = (key === "paid" ? row.paid : null) ?? row.due;
    const month = format(date, "yyyy-MM");
    groups.set(month, [...(groups.get(month) ?? []), row]);
  }
  return Array.from(groups, ([month, list]) => ({
    month,
    label: format(parseISO(`${month}-01`), "MMMM yyyy"),
    total: sumAmounts(list.map(r => r.payment.amount)),
    rows: list,
  }));
}
