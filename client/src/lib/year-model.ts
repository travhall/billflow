import { addDays, addMonths, endOfMonth, format, isBefore, parseISO, startOfDay, startOfMonth } from "date-fns";
import { getNextCycleDueDate, getNextOccurrenceDueDate, isEveryMonth } from "@shared/date-utils";
import type { Bill, Payment } from "@shared/schema";
import { DUE_SOON_DAYS } from "./bill-status";
import { sumAmounts } from "./money";
import { getBillsForMonth, MAX_PAY_AHEAD_MONTHS } from "./month-budget";
import { formatCurrency } from "./utils";

/**
 * The one month-by-month view of bills that Summary and Year both render.
 * Months are "yyyy-MM" strings and a payment belongs to the month it's due.
 */

const MONTHS_BACK = 3;
const MONTHS_AHEAD = 8;
/** How far into next month the current month's "Coming up" list looks. */
const PEEK_DAYS = 14;

export type RowState = "paid" | "overdue" | "dueSoon" | "toPay" | "expected";

export type MonthRow = {
  key: string;
  bill: Bill;
  month: string;
  dueDate: Date;
  paidDate: Date | null;
  amount: string;
  paymentId?: number;
  /** True when no payment row exists yet: date and amount come from the bill. */
  projected: boolean;
  state: RowState;
  payable: boolean;
};

export type MonthSummary = {
  rows: MonthRow[];
  total: number;
  paid: number;
  unpaid: number;
  /** Overdue from earlier months, counted in the current month's `unpaid`. */
  carried: number;
  yearly: number;
  /** How far paid variable bills came in above (+) or below (-) their usual amount. */
  variableDelta: number;
  headline: "left" | "expected" | "paid";
};

export type ComingUpItem = { kind: "payday"; date: Date } | { kind: "bill"; row: MonthRow };

export type YearlyBill = { bill: Bill; dueDate: Date; amount: string };

const monthKey = (date: Date) => format(date, "yyyy-MM");
const toDate = (value: unknown) => parseISO(value as string);
const isPaid = (p: Payment) => p.status === "paid" || Boolean(p.paidDate);

export function windowMonths(today: Date): string[] {
  const first = addMonths(startOfMonth(today), -MONTHS_BACK);
  return Array.from({ length: MONTHS_BACK + 1 + MONTHS_AHEAD }, (_, i) => monthKey(addMonths(first, i)));
}

export function buildRows(bills: Bill[], payments: Payment[], today: Date): MonthRow[] {
  const now = startOfDay(today);
  const soon = addDays(now, DUE_SOON_DAYS);
  const payableUntil = endOfMonth(addMonths(now, MAX_PAY_AHEAD_MONTHS));
  const current = monthKey(now);
  const billsById = new Map(bills.map(b => [b.id, b]));
  const rows: MonthRow[] = [];

  for (const payment of payments) {
    const bill = billsById.get(payment.billId);
    if (!bill) continue;
    const paid = isPaid(payment);
    // Deleting or ending a bill keeps what was paid and drops what wasn't.
    if (bill.archived && !paid) continue;

    const dueDate = toDate(payment.dueDate);
    const state: RowState = paid ? "paid"
      : isBefore(dueDate, now) ? "overdue"
      : dueDate <= soon ? "dueSoon"
      : dueDate <= payableUntil ? "toPay"
      : "expected";

    rows.push({
      key: `p${payment.id}`,
      bill,
      month: monthKey(dueDate),
      dueDate,
      paidDate: payment.paidDate ? toDate(payment.paidDate) : null,
      amount: payment.amount,
      paymentId: payment.id,
      projected: false,
      state,
      payable: !paid && dueDate <= payableUntil,
    });
  }

  for (const month of windowMonths(today)) {
    if (month < current) continue;
    for (const item of getBillsForMonth(bills, payments, toDate(`${month}-01`))) {
      if (!item.projected) continue;
      rows.push({
        key: `b${item.bill.id}-${month}`,
        bill: item.bill,
        month,
        dueDate: item.dueDate,
        paidDate: null,
        amount: item.amount,
        projected: true,
        state: "expected",
        // Paying it creates the missing payment, so only this month's.
        payable: month === current,
      });
    }
  }

  return rows.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.bill.name.localeCompare(b.bill.name));
}

export function monthSummary(rows: MonthRow[], month: string, today: Date): MonthSummary {
  const current = monthKey(today);
  // The same earlier rows comingUp() lists, so the headline can't contradict it.
  const carried = month === current ? rows.filter(r => r.month < current && r.state === "overdue") : [];
  const inMonth = rows.filter(r => r.month === month);
  const paid = inMonth.filter(r => r.state === "paid");
  const unpaid = inMonth.filter(r => r.state !== "paid");
  const sum = (list: MonthRow[]) => sumAmounts(list.map(r => r.amount));
  const variable = paid.filter(r => r.bill.isVariable);

  return {
    rows: inMonth,
    total: sum(inMonth),
    paid: sum(paid),
    unpaid: sum([...carried, ...unpaid]),
    carried: sum(carried),
    yearly: sum(inMonth.filter(r => !isEveryMonth(r.bill))),
    variableDelta: sumAmounts(variable.flatMap(r => [r.amount, -Number(r.bill.defaultAmount)])),
    headline: carried.length || unpaid.some(r => r.state !== "expected") ? "left" : unpaid.length ? "expected" : "paid",
  };
}

export function monthHeadline({ rows, headline, paid, unpaid }: MonthSummary, name: string): string {
  if (headline === "left") return `${formatCurrency(unpaid)} left in ${name}`;
  if (!rows.length) return `Nothing due in ${name}`;
  if (headline === "expected") return `${formatCurrency(unpaid)} expected in ${name}`;
  return `${formatCurrency(paid)} paid in ${name}`;
}

/**
 * Unpaid bills for a month. The current month also carries anything overdue
 * from earlier and the first two weeks of next month.
 */
export function comingUp(rows: MonthRow[], month: string, today: Date): MonthRow[] {
  const current = monthKey(today);
  const peekEnd = addDays(startOfMonth(addMonths(today, 1)), PEEK_DAYS);
  return rows.filter(row => {
    if (row.state === "paid") return false;
    if (row.month === month) return true;
    if (month !== current) return false;
    if (row.month < current) return row.state === "overdue";
    return row.dueDate < peekEnd;
  });
}

/** Slots payday markers between bills; a payday comes before bills due the same day. */
export function withPaydays(rows: MonthRow[], paydays: Date[], from: Date): ComingUpItem[] {
  const start = startOfDay(from).getTime();
  const pending = paydays.filter(d => d.getTime() >= start).sort((a, b) => a.getTime() - b.getTime());
  const items: ComingUpItem[] = [];
  for (const row of rows) {
    while (pending.length && pending[0] <= row.dueDate) items.push({ kind: "payday", date: pending.shift()! });
    items.push({ kind: "bill", row });
  }
  return items.concat(pending.map(date => ({ kind: "payday" as const, date })));
}

/** The stored status never turns "overdue" by itself, so lists read it from the due date. */
export function paymentState(payment: Payment, today: Date): "paid" | "overdue" | "pending" {
  if (isPaid(payment)) return "paid";
  return isBefore(toDate(payment.dueDate), startOfDay(today)) ? "overdue" : "pending";
}

export type NextDue = { dueDate: Date; amount: string; paymentId?: number };

/** What a bill owes next: its earliest unpaid payment, else its next unpaid occurrence. */
export function nextDue(bill: Bill, payments: Payment[], today: Date): NextDue | null {
  const own = payments.filter(p => p.billId === bill.id);
  const unpaid = own.filter(p => !isPaid(p))
    .map(p => ({ dueDate: toDate(p.dueDate), amount: p.amount, paymentId: p.id }))
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())[0];
  if (unpaid) return unpaid;

  const paidMonths = new Set(own.map(p => monthKey(toDate(p.dueDate))));
  // From the start of this month: a date that has passed unpaid is still owed.
  const thisMonth = startOfMonth(today);
  let dueDate = getNextOccurrenceDueDate(bill, thisMonth);
  while (dueDate && (dueDate < thisMonth || paidMonths.has(monthKey(dueDate)))) {
    dueDate = getNextCycleDueDate(dueDate, bill.frequency, bill.intervalYears, bill.intervalMonths, bill.dueDay);
  }
  return dueDate ? { dueDate, amount: bill.defaultAmount, paymentId: undefined } : null;
}

/** The next time each yearly or periodic bill comes due, soonest first. */
export function yearlyAhead(bills: Bill[], payments: Payment[], today: Date): YearlyBill[] {
  const ahead: YearlyBill[] = [];
  for (const bill of bills) {
    if (bill.archived || isEveryMonth(bill)) continue;
    const next = nextDue(bill, payments, today);
    if (next) ahead.push({ bill, dueDate: next.dueDate, amount: next.amount });
  }
  return ahead.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
}

/** What the yearly and periodic bills cost per year, divided by twelve. */
export function setAsidePerMonth(bills: Bill[]): number {
  const perYear = bills
    .filter(b => !b.archived && !isEveryMonth(b))
    .map(b => {
      const amount = Number(b.defaultAmount);
      return b.frequency === "yearly"
        ? amount / (b.intervalYears || 1)
        : (amount * 12) / (b.intervalMonths || 1);
    });
  return Math.round((sumAmounts(perYear) / 12) * 100) / 100;
}
