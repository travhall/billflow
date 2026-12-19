import { describe, expect, it } from "vitest";
import { canPayAhead, getBillsForMonth } from "./month-budget";
import type { Bill, Payment } from "@shared/schema";

const bill = (over: Partial<Bill>): Bill =>
  ({
    id: 1,
    name: "Bill",
    category: "Housing",
    defaultAmount: "100",
    frequency: "monthly",
    dueDay: 1,
    dueMonth: null,
    intervalMonths: null,
    intervalYears: null,
    anchorYear: null,
    isAutoPay: false,
    archived: false,
    ...over,
  }) as unknown as Bill;

const payment = (over: Record<string, unknown>): Payment =>
  ({ id: 1, billId: 1, amount: "100", paidDate: null, status: "pending", ...over }) as unknown as Payment;

const jan = new Date(2027, 0, 1);

describe("getBillsForMonth", () => {
  it("uses the existing next-cycle payment row when there is one", () => {
    const items = getBillsForMonth(
      [bill({ defaultAmount: "100" })],
      [payment({ id: 7, amount: "120", dueDate: "2027-01-01T00:00:00.000" })],
      jan,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ status: "pending", amount: "120", paymentId: 7, projected: false });
    expect(items[0].dueDate.getTime()).toBe(new Date(2027, 0, 1).getTime());
  });

  it("reports a payment already made ahead as paid", () => {
    const items = getBillsForMonth(
      [bill({})],
      [payment({ id: 8, status: "paid", dueDate: "2027-01-01T00:00:00.000" })],
      jan,
    );
    expect(items[0]).toMatchObject({ status: "paid", paymentId: 8 });
  });

  it("projects a bill with no payment row from its schedule and default amount", () => {
    const items = getBillsForMonth([bill({ dueDay: 15, defaultAmount: "55" })], [], new Date(2027, 2, 1));
    expect(items[0]).toMatchObject({ status: "pending", amount: "55", paymentId: undefined, projected: true });
    expect(items[0].dueDate.getTime()).toBe(new Date(2027, 2, 15).getTime());
  });

  it("only includes yearly and every-N-months bills in their occurrence months", () => {
    const yearly = bill({ id: 2, frequency: "yearly", dueMonth: 6, dueDay: 24 });
    const everySix = bill({ id: 3, intervalMonths: 6, dueMonth: 1, anchorYear: 2026, dueDay: 12 });
    expect(getBillsForMonth([yearly, everySix], [], new Date(2027, 0, 1)).map(i => i.bill.id)).toEqual([3]);
    expect(getBillsForMonth([yearly, everySix], [], new Date(2027, 5, 1)).map(i => i.bill.id)).toEqual([2]);
    expect(getBillsForMonth([yearly, everySix], [], new Date(2027, 6, 1)).map(i => i.bill.id)).toEqual([3]);
  });

  it("skips archived bills and clamps day 31 to short months", () => {
    const items = getBillsForMonth(
      [bill({ id: 4, archived: true }), bill({ id: 5, dueDay: 31 })],
      [],
      new Date(2027, 1, 1),
    );
    expect(items.map(i => i.bill.id)).toEqual([5]);
    expect(items[0].dueDate.getTime()).toBe(new Date(2027, 1, 28).getTime());
  });
});

describe("canPayAhead", () => {
  const pending = { status: "pending", projected: false, paymentId: 7 };

  it("allows an unpaid row with a real payment in next month's view", () => {
    expect(canPayAhead(pending, 1)).toBe(true);
  });

  it("is off for the current month and for months beyond next", () => {
    expect(canPayAhead(pending, 0)).toBe(false);
    expect(canPayAhead(pending, 2)).toBe(false);
    expect(canPayAhead(pending, 12)).toBe(false);
  });

  it("is off for rows already paid or only projected from the schedule", () => {
    expect(canPayAhead({ ...pending, status: "paid" }, 1)).toBe(false);
    expect(canPayAhead({ status: "pending", projected: true, paymentId: undefined }, 1)).toBe(false);
  });
});
