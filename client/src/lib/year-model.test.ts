import { describe, expect, it } from "vitest";
import { getPaydaysInMonth } from "@shared/date-utils";
import type { Bill, Payment } from "@shared/schema";
import {
  buildRows,
  comingUp,
  monthHeadline,
  monthSummary,
  nextDue,
  paymentState,
  setAsidePerMonth,
  windowMonths,
  withPaydays,
  yearlyAhead,
} from "./year-model";

const today = new Date(2030, 5, 15);

const bill = (over: Partial<Bill> = {}): Bill =>
  ({
    id: 1,
    name: "Bill",
    category: "Housing",
    defaultAmount: "100",
    isVariable: false,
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

/** `due` is "yyyy-MM-dd", pinned to local midnight as usePayments() delivers it. */
const pay = (due: string, over: Record<string, unknown> = {}): Payment =>
  ({
    id: 1,
    billId: 1,
    amount: "100",
    dueDate: `${due}T00:00:00.000`,
    paidDate: null,
    status: "pending",
    ...over,
  }) as unknown as Payment;

const paid = (due: string, over: Record<string, unknown> = {}): Payment =>
  pay(due, { status: "paid", paidDate: `${due}T00:00:00.000`, ...over });

const rowsFor = (bills: Bill[], payments: Payment[]) => buildRows(bills, payments, today);
const monthsOf = (bills: Bill[], payments: Payment[]) => rowsFor(bills, payments).map(r => r.month);

describe("nextDue after a short month", () => {
  it("goes back to the bill's due day", () => {
    expect(nextDue(bill({ dueDay: 31 }), [paid("2030-06-30")], today)?.dueDate).toEqual(new Date(2030, 6, 31));
  });
});

describe("paymentState", () => {
  it.each([
    [pay("2030-06-14"), "overdue"],
    [pay("2030-06-15"), "pending"],
    [paid("2030-06-01"), "paid"],
  ])("reads %# from the due date, not the stored status", (payment, state) => {
    expect(paymentState(payment, today)).toBe(state);
  });
});

describe("windowMonths", () => {
  it("covers three months back through eight ahead", () => {
    const months = windowMonths(today);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe("2030-03");
    expect(months[11]).toBe("2031-02");
  });
});

describe("buildRows", () => {
  it.each([
    ["2030-06-14", "overdue"],
    ["2030-06-15", "dueSoon"],
    ["2030-06-22", "dueSoon"],
    ["2030-06-23", "toPay"],
    ["2030-07-31", "toPay"],
    ["2030-08-01", "expected"],
  ])("an unpaid payment due %s is %s", (due, state) => {
    const row = rowsFor([bill()], [pay(due)]).find(r => !r.projected)!;
    expect(row.state).toBe(state);
  });

  it("ignores a stored overdue status in favour of the date", () => {
    const row = rowsFor([bill()], [pay("2030-06-30", { status: "overdue" })]).find(r => !r.projected)!;
    expect(row.state).toBe("toPay");
  });

  it("projects a bill with no payments from the current month on", () => {
    const rows = rowsFor([bill()], []);
    expect(rows.map(r => r.month)).toEqual([
      "2030-06", "2030-07", "2030-08", "2030-09", "2030-10", "2030-11", "2030-12", "2031-01", "2031-02",
    ]);
    expect(rows.every(r => r.state === "expected" && r.projected)).toBe(true);
    expect(rows[0].payable).toBe(true);
    expect(rows[1].payable).toBe(false);
  });

  it("lets a real payment due next month be paid", () => {
    const row = rowsFor([bill()], [pay("2030-07-01")]).find(r => r.month === "2030-07")!;
    expect(row).toMatchObject({ projected: false, payable: true, paymentId: 1 });
  });

  it("does not let a paid row or a later real row be paid", () => {
    const rows = rowsFor([bill()], [paid("2030-06-01"), pay("2030-08-01", { id: 2 })]);
    expect(rows.find(r => r.paymentId === 1)!.payable).toBe(false);
    expect(rows.find(r => r.paymentId === 2)!.payable).toBe(false);
  });

  it("projects an every-three-months bill only in its months", () => {
    const quarterly = bill({ intervalMonths: 3, dueMonth: 5, anchorYear: 2030 });
    expect(monthsOf([quarterly], [])).toEqual(["2030-08", "2030-11", "2031-02"]);
  });

  it("clamps a day-31 bill to the end of February", () => {
    const row = rowsFor([bill({ dueDay: 31 })], []).find(r => r.month === "2031-02")!;
    expect(row.dueDate).toEqual(new Date(2031, 1, 28));
  });

  it("keeps only the paid history of an archived bill", () => {
    const rows = rowsFor([bill({ archived: true })], [paid("2030-05-01"), pay("2030-06-01", { id: 2 })]);
    expect(rows.map(r => [r.month, r.state])).toEqual([["2030-05", "paid"]]);
  });

  it("lists and totals two payments of one bill in a month", () => {
    const rows = rowsFor([bill()], [paid("2030-06-01"), pay("2030-06-28", { id: 2, amount: "40" })]);
    const june = monthSummary(rows, "2030-06", today);
    expect(june.rows).toHaveLength(2);
    expect(june.total).toBe(140);
  });
});

describe("monthSummary", () => {
  const two = [bill(), bill({ id: 2 })];
  const summary = (payments: Payment[], month = "2030-06") =>
    monthSummary(rowsFor(two, payments), month, today);

  it("adds cents without drift", () => {
    expect(summary([paid("2030-06-01", { amount: "0.10" }), paid("2030-06-02", { id: 2, billId: 2, amount: "0.20" })]).total).toBe(0.3);
  });

  it("splits paid and unpaid", () => {
    const june = summary([paid("2030-06-01"), pay("2030-06-20", { id: 2, billId: 2, amount: "25" })]);
    expect(june).toMatchObject({ total: 125, paid: 100, unpaid: 25 });
  });

  it("counts yearly bills and variable differences", () => {
    const bills = [
      bill({ isVariable: true }),
      bill({ id: 2, frequency: "yearly", dueMonth: 6, defaultAmount: "90" }),
    ];
    const june = monthSummary(
      rowsFor(bills, [paid("2030-06-01", { amount: "112.50" }), paid("2030-06-02", { id: 2, billId: 2, amount: "99" })]),
      "2030-06",
      today,
    );
    expect(june.yearly).toBe(99);
    expect(june.variableDelta).toBe(12.5);
  });

  it.each([
    ["overdue", "2030-06-01", "left"],
    ["due soon", "2030-06-18", "left"],
    ["to pay", "2030-06-30", "left"],
  ])("says left when something is %s", (_label, due, headline) => {
    expect(summary([pay(due), paid("2030-06-02", { id: 2, billId: 2 })]).headline).toBe(headline);
  });

  it("says expected when everything unpaid is expected", () => {
    expect(summary([], "2030-09").headline).toBe("expected");
  });

  it("says paid when nothing is unpaid", () => {
    expect(summary([paid("2030-06-01"), paid("2030-06-02", { id: 2, billId: 2 })]).headline).toBe("paid");
  });
});

describe("comingUp", () => {
  it("includes the first fourteen days of next month, but no later", () => {
    const rows = buildRows(
      [bill(), bill({ id: 2 })],
      [pay("2030-07-01"), pay("2030-07-15", { id: 2, billId: 2 })],
      new Date(2030, 5, 25),
    );
    const ids = comingUp(rows, "2030-06", new Date(2030, 5, 25)).map(r => r.paymentId);
    expect(ids).toContain(1);
    expect(ids).not.toContain(2);
  });

  it("carries an old unpaid payment into the current month", () => {
    const rows = rowsFor([bill()], [pay("2029-11-01")]);
    const first = comingUp(rows, "2030-06", today)[0];
    expect(first).toMatchObject({ month: "2029-11", state: "overdue" });
  });

  it("shows only a later month's own unpaid bills", () => {
    const rows = rowsFor([bill()], [pay("2030-06-01")]);
    expect(comingUp(rows, "2030-09", today).map(r => r.month)).toEqual(["2030-09"]);
  });

  it("leaves paid bills out", () => {
    const rows = rowsFor([bill()], [paid("2030-06-01"), pay("2030-07-01", { id: 2 })]);
    expect(comingUp(rows, "2030-06", today).map(r => r.paymentId)).toEqual([2]);
  });
});

describe("withPaydays", () => {
  const rows = rowsFor([bill()], [pay("2030-06-21")]).filter(r => r.month === "2030-06");

  it("puts a payday before a bill due the same day and drops earlier ones", () => {
    const list = withPaydays(rows, [new Date(2030, 5, 7), new Date(2030, 5, 21)], today);
    expect(list.map(i => i.kind)).toEqual(["payday", "bill"]);
  });

  it("is just the bills without a schedule", () => {
    expect(withPaydays(rows, [], today).map(i => i.kind)).toEqual(["bill"]);
  });

  it("gets its markers from the saved schedule", () => {
    expect(getPaydaysInMonth({ type: "monthly", daysOfMonth: [31] }, 2031, 1)).toEqual([new Date(2031, 1, 28)]);
    expect(getPaydaysInMonth({ type: "interval", anchorDate: new Date(2030, 5, 7), intervalDays: 14 }, 2030, 5))
      .toEqual([new Date(2030, 5, 7), new Date(2030, 5, 21)]);
  });
});

describe("yearlyAhead", () => {
  const yearly = (over: Partial<Bill>) => bill({ frequency: "yearly", ...over });

  it("lists non-monthly bills soonest first, preferring the real payment", () => {
    const bills = [
      bill(),
      yearly({ id: 2, dueMonth: 9 }),
      yearly({ id: 3, dueMonth: 1, defaultAmount: "50" }),
      yearly({ id: 4, dueMonth: 7, archived: true }),
    ];
    const ahead = yearlyAhead(bills, [pay("2030-09-03", { billId: 2, amount: "130" })], today);
    expect(ahead.map(a => [a.bill.id, a.dueDate, a.amount])).toEqual([
      [2, new Date(2030, 8, 3), "130"],
      [3, new Date(2031, 0, 1), "50"],
    ]);
  });

  it("moves on once this year's occurrence is paid", () => {
    const ahead = yearlyAhead([yearly({ dueMonth: 9 })], [paid("2030-09-01")], today);
    expect(ahead[0].dueDate).toEqual(new Date(2031, 8, 1));
  });
});

describe("setAsidePerMonth", () => {
  it("spreads periodic costs across the year", () => {
    const bills = [
      bill(),
      bill({ id: 2, intervalMonths: 6, dueMonth: 1, anchorYear: 2030, defaultAmount: "600" }),
      bill({ id: 3, frequency: "yearly", dueMonth: 3, intervalYears: 2, anchorYear: 2030, defaultAmount: "240" }),
      bill({ id: 4, frequency: "yearly", dueMonth: 3, defaultAmount: "120" }),
      bill({ id: 5, frequency: "yearly", dueMonth: 3, defaultAmount: "999", archived: true }),
    ];
    expect(setAsidePerMonth(bills)).toBe(120);
  });
});

describe("nextDue", () => {
  it("prefers the earliest unpaid payment", () => {
    const next = nextDue(bill(), [pay("2030-08-01", { id: 2 }), pay("2030-07-01", { id: 3 })], today);
    expect(next).toMatchObject({ paymentId: 3, amount: "100", dueDate: new Date(2030, 6, 1) });
  });

  it("falls back to the next occurrence that isn't paid", () => {
    const next = nextDue(bill({ dueDay: 20 }), [paid("2030-06-20")], today);
    expect(next).toMatchObject({ paymentId: undefined, dueDate: new Date(2030, 6, 20) });
  });
});

describe("monthSummary carry-over and headline", () => {
  const two = [bill(), bill({ id: 2 })];
  const lateMay = [
    pay("2030-05-01", { amount: "900" }),
    paid("2030-06-01", { id: 2 }),
    paid("2030-06-01", { id: 3, billId: 2 }),
  ];
  const summary = (payments: Payment[], month = "2030-06") =>
    monthSummary(rowsFor(two, payments), month, today);

  it("counts earlier overdue payments in the current month's amount left", () => {
    expect(summary(lateMay)).toMatchObject({ unpaid: 900, carried: 900, paid: 200, total: 200, headline: "left" });
    expect(monthHeadline(summary(lateMay), "June")).toBe("$900.00 left in June");
  });

  it("leaves other months alone", () => {
    expect(summary(lateMay, "2030-07").carried).toBe(0);
  });

  it("is not 'nothing due' when only an older payment is owed", () => {
    const onlyOld = monthSummary(rowsFor([bill({ frequency: "yearly", dueMonth: 3 })], [pay("2030-03-01")]), "2030-06", today);
    expect(monthHeadline(onlyOld, "June")).toBe("$100.00 left in June");
  });

  it("says what is still expected, not the whole month", () => {
    const july = summary([paid("2030-07-01", { amount: "300" })], "2030-07");
    expect(monthHeadline(july, "July")).toBe("$100.00 expected in July");
  });
});

describe("nextDue for a missed occurrence with no payment row", () => {
  it("still offers this month's", () => {
    // June 3 has passed by June 15.
    const next = nextDue(bill({ dueDay: 3 }), [paid("2030-05-03")], today);
    expect(next?.dueDate).toEqual(new Date(2030, 5, 3));
  });

  it("does the same for a yearly bill", () => {
    const next = nextDue(bill({ frequency: "yearly", dueMonth: 6, dueDay: 3 }), [], today);
    expect(next?.dueDate).toEqual(new Date(2030, 5, 3));
  });

  it("does not reach back to an earlier month", () => {
    const next = nextDue(bill({ frequency: "yearly", dueMonth: 3 }), [], today);
    expect(next?.dueDate).toEqual(new Date(2031, 2, 1));
  });
});
