import { describe, expect, it } from "vitest";
import type { Bill, Payment } from "@shared/schema";
import { DEFAULT_SORT, groupByMonth, historyRows } from "./history-model";

const today = new Date(2026, 11, 26);

const bill = (id: number, name: string, archived = false) => ({ id, name, archived }) as unknown as Bill;

// Dates arrive from the API already pinned to their calendar day (see calendar-date.ts).
const payment = (id: number, billId: number, due: string, amount: string, paid?: string) =>
  ({
    id,
    billId,
    amount,
    dueDate: `${due}T00:00:00.000`,
    paidDate: paid ? `${paid}T00:00:00.000` : null,
    status: paid ? "paid" : "pending",
  }) as unknown as Payment;

const bills = [bill(1, "Rent"), bill(2, "VPN"), bill(3, "Domain"), bill(4, "Old gym", true)];

const payments = [
  payment(1, 1, "2026-11-01", "1400.00", "2026-11-02"),
  payment(2, 1, "2026-12-01", "1400.00", "2026-11-30"),
  payment(3, 3, "2026-12-14", "18.50", "2026-12-13"),
  payment(4, 2, "2028-03-09", "89.00"),
  payment(5, 3, "2027-02-14", "18.50"),
  payment(6, 1, "2026-12-22", "1400.00"),
  payment(7, 4, "2026-10-01", "30.00"),
  payment(8, 4, "2026-09-01", "30.00", "2026-09-01"),
  payment(9, 1, "2027-01-01", "1400.00"),
];

const ids = (rows: { payment: Payment }[]) => rows.map(r => r.payment.id);

describe("historyRows", () => {
  it("lists paid payments newest paid first", () => {
    expect(ids(historyRows(payments, bills, "paid", DEFAULT_SORT.paid, today))).toEqual([3, 2, 1, 8]);
  });

  it("lists upcoming payments soonest due first, without archived bills' leftovers", () => {
    expect(ids(historyRows(payments, bills, "upcoming", DEFAULT_SORT.upcoming, today))).toEqual([6, 9, 5, 4]);
  });

  it("marks upcoming rows overdue, due soon or pending", () => {
    const states = historyRows(payments, bills, "upcoming", DEFAULT_SORT.upcoming, today).map(r => r.state);
    expect(states).toEqual(["overdue", "dueSoon", "pending", "pending"]);
  });

  it("sorts by amount and by name in either direction", () => {
    const byAmount = historyRows(payments, bills, "paid", { key: "amount", dir: "asc" }, today);
    expect(ids(byAmount)).toEqual([3, 8, 2, 1]);
    const byName = historyRows(payments, bills, "paid", { key: "name", dir: "desc" }, today);
    expect(byName.map(r => r.name)).toEqual(["Rent", "Rent", "Old gym", "Domain"]);
  });
});

describe("groupByMonth", () => {
  it("splits date-sorted rows into months with their totals", () => {
    const groups = groupByMonth(historyRows(payments, bills, "paid", DEFAULT_SORT.paid, today), "paid");
    expect(groups.map(g => [g.label, g.total, g.rows.length])).toEqual([
      ["December 2026", 18.5, 1],
      ["November 2026", 2800, 2],
      ["September 2026", 30, 1],
    ]);
  });
});
