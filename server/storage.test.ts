import { describe, it, expect, beforeEach, vi } from "vitest";

// A US timezone, where reading stored UTC days with local getters goes wrong.
vi.hoisted(() => { process.env.TZ = "America/Chicago"; });

// storage.ts imports `db` from ./db, which connects to DATABASE_URL (the real
// Neon database) at import time. Swap it for an in-process PGlite Postgres
// built from shared/schema.ts so these tests never touch a real database.
vi.mock("./db", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { generateDrizzleJson, generateMigration } = await import("drizzle-kit/api");
  const schema = await import("@shared/schema");

  const client = new PGlite();
  const db = drizzle(client, { schema });

  const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
  for (const statement of statements) await client.exec(statement);

  return { db };
});

import { sql } from "drizzle-orm";
import { db } from "./db";
import { storage } from "./storage";
import { bills, payments, type Bill, type Payment } from "@shared/schema";

async function createBill(overrides: Partial<typeof bills.$inferInsert> = {}): Promise<Bill> {
  const [bill] = await db.insert(bills).values({
    name: "Test Bill",
    category: "Housing",
    defaultAmount: "100.00",
    frequency: "monthly",
    dueDay: 1,
    ...overrides,
  }).returning();
  return bill;
}

async function createPayment(billId: number, dueDate: Date, status: "paid" | "pending" = "pending"): Promise<Payment> {
  const [payment] = await db.insert(payments).values({
    billId,
    amount: "100.00",
    dueDate,
    status,
    paidDate: status === "paid" ? dueDate : null,
  }).returning();
  return payment;
}

async function allPayments(billId: number): Promise<Payment[]> {
  const rows = await storage.getPaymentsByBill(billId);
  return rows.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
}

const summarize = (rows: Payment[]) => rows.map(p => [new Date(p.dueDate).getUTCMonth() + 1, p.status]);

const SEP = new Date(2026, 8, 1);
const OCT = new Date(2026, 9, 1);

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE payments, bills RESTART IDENTITY`);
});

// The deployed server writes due dates at UTC midnight; a US machine reads that
// instant as the evening before. These rows reproduce that mix.
const utcDay = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day));
const calendarDay = (stored: Date | string) => new Date(stored).toISOString().slice(0, 10);

async function dueDays(billId: number): Promise<[string, string][]> {
  return (await allPayments(billId)).map(p => [calendarDay(p.dueDate), p.status]);
}

describe("due dates are calendar days", () => {
  it("rolls a payment stored at UTC midnight into the next month, not a day early", async () => {
    const bill = await createBill();
    const oct = await createPayment(bill.id, utcDay(2026, 9, 1));

    const { next } = await storage.markPaidAndReset(oct.id, { amount: "100.00", paidDate: utcDay(2026, 9, 1) });

    expect(calendarDay(next.dueDate)).toBe("2026-11-01");
  });

  it("goes back to the 31st after February", async () => {
    const bill = await createBill({ dueDay: 31 });
    const feb = await createPayment(bill.id, utcDay(2027, 1, 28));

    const { next } = await storage.markPaidAndReset(feb.id, { amount: "100.00", paidDate: utcDay(2027, 1, 28) });

    expect(calendarDay(next.dueDate)).toBe("2027-03-31");
  });

  it("undo removes the queued row even when the two rows were written at different hours", async () => {
    const bill = await createBill();
    const oct = await createPayment(bill.id, utcDay(2026, 9, 1), "paid");
    await createPayment(bill.id, new Date(Date.UTC(2026, 10, 1, 6)));

    await storage.revertPayment(oct.id);

    expect(await dueDays(bill.id)).toEqual([["2026-10-01", "pending"]]);
  });

  it("editing a bill keeps its unpaid payment in the same month", async () => {
    const bill = await createBill();
    await createPayment(bill.id, utcDay(2026, 9, 1));

    await storage.updateBill(bill.id, { dueDay: 5 });

    expect(await dueDays(bill.id)).toEqual([["2026-10-05", "pending"]]);
  });

  it("does not auto-pay a bill on its own due day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 8, 26, 9, 0, 0));
    try {
      const bill = await createBill({ isAutoPay: true, dueDay: 26 });
      await createPayment(bill.id, utcDay(2026, 8, 26));

      await storage.processAutoPay();

      expect(await dueDays(bill.id)).toEqual([["2026-09-26", "pending"]]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("recordPayment", () => {
  const input = (billId: number, queueNext = true) =>
    ({ billId, amount: "100.00", dueDate: SEP, paidDate: SEP, queueNext });

  it("records a paid payment and queues the next cycle", async () => {
    const bill = await createBill();

    await storage.recordPayment(input(bill.id));

    expect(await dueDays(bill.id)).toEqual([["2026-09-01", "paid"], ["2026-10-01", "pending"]]);
  });

  it("a retry updates the same payment instead of adding a second one", async () => {
    const bill = await createBill();
    const first = await storage.recordPayment(input(bill.id));

    const again = await storage.recordPayment({ ...input(bill.id), amount: "90.00" });

    expect(again.id).toBe(first.id);
    expect(again.amount).toBe("90.00");
    expect(await allPayments(bill.id)).toHaveLength(2);
  });

  it("marks the month's unpaid row paid when one already exists", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, utcDay(2026, 8, 1));

    const paid = await storage.recordPayment(input(bill.id, false));

    expect(paid.id).toBe(sep.id);
    expect(await dueDays(bill.id)).toEqual([["2026-09-01", "paid"]]);
  });

  it("queues nothing over a next month that is already paid", async () => {
    const bill = await createBill();
    await createPayment(bill.id, utcDay(2026, 9, 1), "paid");

    await storage.recordPayment(input(bill.id));

    expect(await dueDays(bill.id)).toEqual([["2026-09-01", "paid"], ["2026-10-01", "paid"]]);
  });

  it("refuses an unknown bill", async () => {
    await expect(storage.recordPayment(input(999))).rejects.toThrow("Bill not found");
  });

  it("a final payment reuses the month's existing payment", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, utcDay(2026, 8, 1), "paid");

    const { paid } = await storage.recordFinalPayment(bill.id, { amount: "100.00", paidDate: SEP, dueDate: SEP });

    expect(paid.id).toBe(sep.id);
    expect(await allPayments(bill.id)).toHaveLength(1);
  });
});

describe("purgeBill", () => {
  it("permanently removes an archived bill and its payments, leaving others", async () => {
    const test = await createBill({ archived: true });
    await createPayment(test.id, SEP, "paid");
    const real = await createBill({ name: "Real" });
    await createPayment(real.id, SEP, "paid");

    await storage.purgeBill(test.id);

    expect(await storage.getBill(test.id)).toBeUndefined();
    expect(await allPayments(test.id)).toHaveLength(0);
    expect(await allPayments(real.id)).toHaveLength(1);
  });

  it("refuses an active bill and changes nothing", async () => {
    const bill = await createBill();
    await createPayment(bill.id, SEP, "paid");

    await expect(storage.purgeBill(bill.id)).rejects.toThrow("Only archived bills");

    expect(await allPayments(bill.id)).toHaveLength(1);
  });
});

describe("markPaidAndReset", () => {
  it("marks the payment paid and queues exactly one next-cycle payment", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);

    const { paid, next } = await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });

    expect(paid.status).toBe("paid");
    expect(calendarDay(next.dueDate)).toBe("2026-10-01");
    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "pending"]]);
  });

  it("queues an every-6-months bill's next payment 6 months out", async () => {
    const bill = await createBill({ intervalMonths: 6, dueMonth: 9, anchorYear: 2026 });
    const sep = await createPayment(bill.id, SEP);

    const { next } = await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });

    expect(calendarDay(next.dueDate)).toBe("2027-03-01");
  });

  it("paying ahead queues the following month without duplicating rows", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    const { next: oct } = await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });

    await storage.markPaidAndReset(oct.id, { amount: "100.00", paidDate: new Date(2026, 8, 23) });

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "paid"], [11, "pending"]]);
  });

  it("resetPayment returns the existing unpaid payment instead of inserting a duplicate", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    const { next } = await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });

    const again = await storage.resetPayment(sep.id);

    expect(again.id).toBe(next.id);
    expect(await allPayments(bill.id)).toHaveLength(2);
  });
});

describe("revertPayment", () => {
  it("reverts a paid payment to pending and removes its queued next-cycle row", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });

    const reverted = await storage.revertPayment(sep.id);

    expect(reverted.status).toBe("pending");
    expect(reverted.paidDate).toBeNull();
    expect(summarize(await allPayments(bill.id))).toEqual([[9, "pending"]]);
  });

  it("undoing a payment made ahead reverts October and removes November, leaving September paid", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    const { next: oct } = await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });
    await storage.markPaidAndReset(oct.id, { amount: "100.00", paidDate: new Date(2026, 8, 23) });

    const reverted = await storage.revertPayment(oct.id);

    expect(reverted.id).toBe(oct.id);
    expect(reverted.status).toBe("pending");
    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "pending"]]);
    const [septemberRow] = await allPayments(bill.id);
    expect(septemberRow.paidDate).not.toBeNull();
  });

  it("peels back one payment at a time when paid two months ahead", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    const { next: oct } = await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });
    const { next: nov } = await storage.markPaidAndReset(oct.id, { amount: "100.00", paidDate: new Date(2026, 8, 23) });
    await storage.markPaidAndReset(nov.id, { amount: "100.00", paidDate: new Date(2026, 8, 23) });
    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "paid"], [11, "paid"], [12, "pending"]]);

    await storage.revertPayment(nov.id);

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "paid"], [11, "pending"]]);
  });

  it("reverting the current month while a later month is already paid leaves the later payment alone", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    const { next: oct } = await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });
    await storage.markPaidAndReset(oct.id, { amount: "100.00", paidDate: new Date(2026, 8, 23) });

    await storage.revertPayment(sep.id);

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "pending"], [10, "paid"], [11, "pending"]]);
  });

  it("refuses to revert an Auto Pay bill's payment and changes nothing", async () => {
    const bill = await createBill({ isAutoPay: true });
    const sep = await createPayment(bill.id, SEP);
    await storage.markPaidAndReset(sep.id, { amount: "100.00", paidDate: new Date(2026, 8, 2) });

    await expect(storage.revertPayment(sep.id)).rejects.toThrow(/Auto Pay/);

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "pending"]]);
  });

  it("rolls yearly bills forward and back by a year", async () => {
    const bill = await createBill({ frequency: "yearly", dueMonth: 6, dueDay: 24 });
    const y2026 = await createPayment(bill.id, new Date(2026, 5, 24));
    const { next } = await storage.markPaidAndReset(y2026.id, { amount: "100.00", paidDate: new Date(2026, 5, 20) });
    expect(calendarDay(next.dueDate)).toBe("2027-06-24");

    await storage.revertPayment(y2026.id);

    expect(await allPayments(bill.id)).toHaveLength(1);
  });
});

describe("bills with no payment rows yet", () => {
  // processAutoPay/createBill read `new Date()`, so pin the clock to Sep 26
  // (only Date is faked — PGlite needs real timers).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 8, 26, 9, 0, 0));
    return () => vi.useRealTimers();
  });

  it("createBill queues the first pending payment for the current cycle", async () => {
    const bill = await storage.createBill({
      name: "New Bill", category: "Education", defaultAmount: "528.00", frequency: "monthly", dueDay: 25,
    });

    const rows = await allPayments(bill.id);
    expect(summarize(rows)).toEqual([[9, "pending"]]);
    expect(calendarDay(rows[0].dueDate)).toBe("2026-09-25");
    expect(rows[0].amount).toBe("528.00");
  });

  it("processAutoPay pays an Auto Pay bill that has no payment rows and whose due date passed", async () => {
    const bill = await createBill({ isAutoPay: true, dueDay: 25, defaultAmount: "528.00" });

    await storage.processAutoPay();

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "pending"]]);
  });

  it("processAutoPay queues, but does not pay, an Auto Pay bill that isn't due yet", async () => {
    const bill = await createBill({ isAutoPay: true, dueDay: 28 });

    await storage.processAutoPay();

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "pending"]]);
  });

  it("processAutoPay is idempotent for a bill with no payment rows", async () => {
    const bill = await createBill({ isAutoPay: true, dueDay: 25 });

    await storage.processAutoPay();
    await storage.processAutoPay();

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "pending"]]);
  });

  it("processAutoPay leaves an archived bill's leftover unpaid payment alone", async () => {
    const bill = await createBill({ isAutoPay: true, archived: true });
    await createPayment(bill.id, SEP);

    await storage.processAutoPay();

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "pending"]]);
  });

  it("processAutoPay leaves non-Auto-Pay and archived bills without payment rows alone", async () => {
    const manual = await createBill({ isAutoPay: false, dueDay: 25 });
    const archived = await createBill({ isAutoPay: true, dueDay: 25, archived: true });

    await storage.processAutoPay();

    expect(await allPayments(manual.id)).toHaveLength(0);
    expect(await allPayments(archived.id)).toHaveLength(0);
  });
});

describe("recordFinalPayment", () => {
  it("marks the pending payment paid, queues nothing next, and ends the bill", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    const paidDate = new Date(2026, 8, 2);

    const result = await storage.recordFinalPayment(bill.id, {
      paymentId: sep.id, amount: "80.00", paidDate, dueDate: SEP, confirmationNumber: "ABC",
    });

    expect(result.paid.status).toBe("paid");
    expect(result.paid.amount).toBe("80.00");
    expect(result.paid.confirmationNumber).toBe("ABC");
    expect(result.bill.archived).toBe(true);
    expect(new Date(result.bill.endedAt!).getTime()).toBe(paidDate.getTime());
    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"]]);
  });

  it("drops a next-cycle payment that was already queued (paid ahead)", async () => {
    const bill = await createBill();
    await createPayment(bill.id, SEP, "paid");
    const oct = await createPayment(bill.id, OCT);
    await createPayment(bill.id, new Date(2026, 10, 1)); // stray extra unpaid row

    await storage.recordFinalPayment(bill.id, { paymentId: oct.id, amount: "100.00", paidDate: OCT, dueDate: OCT });

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "paid"]]);
  });

  it("records a new paid payment when no paymentId is given", async () => {
    const bill = await createBill();

    const { paid } = await storage.recordFinalPayment(bill.id, { amount: "100.00", paidDate: SEP, dueDate: SEP });

    expect(paid.billId).toBe(bill.id);
    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"]]);
  });

  it("refuses a payment that belongs to another bill and changes nothing", async () => {
    const bill = await createBill();
    const other = await createBill({ name: "Other" });
    const otherSep = await createPayment(other.id, SEP);

    await expect(storage.recordFinalPayment(bill.id, {
      paymentId: otherSep.id, amount: "100.00", paidDate: SEP, dueDate: SEP,
    })).rejects.toThrow("Payment not found");

    expect((await storage.getBill(bill.id))!.archived).toBe(false);
    expect(summarize(await allPayments(other.id))).toEqual([[9, "pending"]]);
  });

  it("keeps an ended Auto Pay bill out of the Auto Pay backfill", async () => {
    const bill = await createBill({ isAutoPay: true });
    const sep = await createPayment(bill.id, SEP);
    await storage.recordFinalPayment(bill.id, { paymentId: sep.id, amount: "100.00", paidDate: SEP, dueDate: SEP });

    await storage.processAutoPay();

    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"]]);
  });
});

describe("reopenBill", () => {
  it("un-ends the bill and queues the cycle after its final payment", async () => {
    const bill = await createBill();
    const sep = await createPayment(bill.id, SEP);
    await storage.recordFinalPayment(bill.id, { paymentId: sep.id, amount: "100.00", paidDate: SEP, dueDate: SEP });

    const reopened = await storage.reopenBill(bill.id);

    expect(reopened.archived).toBe(false);
    expect(reopened.endedAt).toBeNull();
    expect(summarize(await allPayments(bill.id))).toEqual([[9, "paid"], [10, "pending"]]);
  });

  it("refuses to reopen a deleted (archived, never ended) bill", async () => {
    const bill = await createBill();
    await storage.deleteBill(bill.id);

    await expect(storage.reopenBill(bill.id)).rejects.toThrow("Bill not found");
    expect((await storage.getBill(bill.id))!.archived).toBe(true);
  });
});
