import { db } from "./db";
import {
  bills, payments, categoryBudgets, paySchedules,
  type Bill, type InsertBill, type Payment, type InsertPayment,
  type UpdateBillRequest, type UpdatePaymentRequest,
  type CategoryBudget, type PaySchedule, type InsertPaySchedule,
} from "@shared/schema";
import { eq, desc, inArray, and, ne, sql, notExists, isNotNull } from "drizzle-orm";
import { fromCalendarDay, getNextCycleDueDate, getNextOccurrenceDueDate, toCalendarDay } from "@shared/date-utils";

// Arbitrary constants identifying the Auto Pay backfill and per-bill payment
// recording in pg_advisory_xact_lock.
const BACKFILL_LOCK_KEY = 5100;
const RECORD_LOCK_KEY = 5101;

export type RecordPaymentInput = {
  billId: number;
  amount: string;
  dueDate: Date;
  paidDate: Date;
  confirmationNumber?: string;
  /** Also queue the next cycle's payment, in the same transaction. */
  queueNext: boolean;
};

type Executor = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

export type FinalPaymentInput = {
  /** The bill's existing unpaid payment to mark paid; omitted to record a new one. */
  paymentId?: number;
  amount: string;
  paidDate: Date;
  /** Due date for a newly recorded payment (ignored when paymentId is given). */
  dueDate: Date;
  confirmationNumber?: string;
};

export interface IStorage {
  getBills(): Promise<Bill[]>;
  getBill(id: number): Promise<Bill | undefined>;
  createBill(bill: InsertBill): Promise<Bill>;
  updateBill(id: number, updates: UpdateBillRequest): Promise<Bill>;
  deleteBill(id: number): Promise<void>;

  getPayments(): Promise<Payment[]>;
  getPaymentsByBill(billId: number): Promise<Payment[]>;
  processAutoPay(): Promise<void>;
  createPayment(payment: InsertPayment): Promise<Payment>;
  recordPayment(input: RecordPaymentInput): Promise<Payment>;
  purgeBill(id: number): Promise<void>;
  updatePayment(id: number, updates: UpdatePaymentRequest): Promise<Payment>;
  deletePayment(id: number): Promise<void>;
  resetPayment(id: number): Promise<Payment>;
  revertPayment(id: number): Promise<Payment>;
  markPaidAndReset(id: number, updates: { amount: string; paidDate: Date; confirmationNumber?: string }): Promise<{ paid: Payment; next: Payment }>;
  recordFinalPayment(billId: number, input: FinalPaymentInput): Promise<{ paid: Payment; bill: Bill }>;
  reopenBill(billId: number): Promise<Bill>;

  getBudgets(): Promise<CategoryBudget[]>;
  upsertBudget(category: string, monthlyLimit: string): Promise<CategoryBudget>;
  deleteBudget(id: number): Promise<void>;

  getPaySchedule(): Promise<PaySchedule | undefined>;
  upsertPaySchedule(schedule: InsertPaySchedule): Promise<PaySchedule>;
}

export class DatabaseStorage implements IStorage {
  async getBills(): Promise<Bill[]> {
    return await db.select().from(bills);
  }

  async getBill(id: number): Promise<Bill | undefined> {
    const [bill] = await db.select().from(bills).where(eq(bills.id, id));
    return bill;
  }

  async createBill(bill: InsertBill): Promise<Bill> {
    return await db.transaction(async (tx) => {
      const [newBill] = await tx.insert(bills).values(bill).returning();
      await this.queueFirstPayment(newBill, tx);
      return newBill;
    });
  }

  // A bill with no payment rows has no cycle for Auto Pay or the dashboard
  // to act on (the dashboard would invent a status from the due date, and
  // processAutoPay only scans real rows). Every bill therefore starts with
  // its current cycle's pending payment. Returns null when the bill has no
  // computable due date (e.g. a yearly bill missing its due month).
  private async queueFirstPayment(bill: Bill, executor: Executor): Promise<Payment | null> {
    const dueDate = getNextOccurrenceDueDate(bill, new Date());
    if (!dueDate) return null;
    const [payment] = await executor.insert(payments).values({
      billId: bill.id,
      amount: bill.defaultAmount,
      dueDate: fromCalendarDay(dueDate),
      status: "pending",
    }).returning();
    return payment;
  }

  // Bills created before createBill queued a first payment (or by any other
  // path that skipped it) can be Auto Pay with no rows at all, which
  // processAutoPay would never see. Give them their first payment so the
  // normal overdue sweep below picks them up. The advisory lock serializes
  // concurrent requests so two of them can't both queue one.
  private async backfillAutoPayPayments(): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${BACKFILL_LOCK_KEY})`);
      const missing = await tx.select().from(bills).where(and(
        eq(bills.isAutoPay, true),
        eq(bills.archived, false),
        notExists(tx.select({ one: sql`1` }).from(payments).where(eq(payments.billId, bills.id))),
      ));
      for (const bill of missing) await this.queueFirstPayment(bill, tx);
    });
  }

  async updateBill(id: number, updates: UpdateBillRequest): Promise<Bill> {
    const [updated] = await db.update(bills).set(updates).where(eq(bills.id, id)).returning();
    if (!updated) throw new Error("Bill not found");

    const amountChanged = updates.defaultAmount !== undefined;
    const scheduleChanged = updates.dueDay !== undefined || updates.dueMonth !== undefined || updates.frequency !== undefined
      || updates.intervalYears !== undefined || updates.intervalMonths !== undefined || updates.anchorYear !== undefined;

    // A not-yet-paid payment is just a preview generated from the bill's
    // amount/schedule — nothing has actually happened for that cycle yet,
    // so it should track corrections. Paid payments are a locked
    // historical record and are never touched here. When the schedule
    // changes, each pending payment's own due date is used as the
    // reference so it stays in the same cycle (month/year) it already
    // represents, just recomputed with the corrected day/month.
    if (amountChanged || scheduleChanged) {
      const pending = await db.select().from(payments)
        .where(and(eq(payments.billId, id), ne(payments.status, "paid")));

      for (const payment of pending) {
        const patch: { amount?: string; dueDate?: Date } = {};
        if (amountChanged) patch.amount = updated.defaultAmount;
        if (scheduleChanged) {
          // Falls forward to the next occurrence when the payment's month is
          // no longer one (e.g. a monthly bill switched to every 6 months).
          const correctedDueDate = getNextOccurrenceDueDate(updated, toCalendarDay(payment.dueDate));
          if (correctedDueDate) patch.dueDate = fromCalendarDay(correctedDueDate);
        }
        if (Object.keys(patch).length > 0) {
          await db.update(payments).set(patch).where(eq(payments.id, payment.id));
        }
      }
    }

    return updated;
  }

  async deleteBill(id: number): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.update(bills).set({ archived: true }).where(eq(bills.id, id));
      await tx.delete(payments).where(and(eq(payments.billId, id), ne(payments.status, "paid")));
    });
  }

  // Permanent, unlike deleteBill: for clearing out test or mistaken bills.
  async purgeBill(id: number): Promise<void> {
    await db.transaction(async (tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, id));
      if (!bill) throw new Error("Bill not found");
      if (!bill.archived) throw new Error("Only archived bills can be deleted permanently");
      await tx.delete(payments).where(eq(payments.billId, id));
      await tx.delete(bills).where(eq(bills.id, id));
    });
  }

  async getPayments(): Promise<Payment[]> {
    return await db.select().from(payments).orderBy(desc(payments.dueDate));
  }

  async processAutoPay(): Promise<void> {
    await this.backfillAutoPayPayments();

    const allPayments = await db.select().from(payments);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const overduePending = allPayments.filter(
      (p) => p.status !== "paid" && toCalendarDay(p.dueDate) < today
    );

    if (overduePending.length === 0) return;

    // Batch-fetch the bills for every overdue payment in one query instead
    // of one query per payment.
    const billIds = Array.from(new Set(overduePending.map((p) => p.billId)));
    const relevantBills = await db.select().from(bills).where(inArray(bills.id, billIds));
    const billsById = new Map(relevantBills.map((b) => [b.id, b]));

    // Archived bills can still hold an unpaid row from before archiving
    // removed it; paying those would record charges that never happened.
    const autoPayPayments = overduePending.filter((p) => {
      const bill = billsById.get(p.billId);
      return bill?.isAutoPay && !bill.archived;
    });

    if (autoPayPayments.length === 0) return;

    await db.transaction(async (tx) => {
      for (const payment of autoPayPayments) {
        const updated = await tx.update(payments)
          .set({ status: "paid", paidDate: new Date() })
          .where(and(eq(payments.id, payment.id), ne(payments.status, "paid")))
          .returning();
        if (updated.length === 0) continue; // another concurrent request already claimed it
        await this.resetPayment(payment.id, tx);
      }
    });
  }

  async getPaymentsByBill(billId: number): Promise<Payment[]> {
    return await db.select().from(payments).where(eq(payments.billId, billId)).orderBy(desc(payments.dueDate));
  }

  async createPayment(payment: InsertPayment): Promise<Payment> {
    const [newPayment] = await db.insert(payments).values(payment).returning();
    return newPayment;
  }

  // A bill has one payment per month, so that row is what a submit refers to.
  private async findPaymentInMonth(billId: number, day: Date, executor: Executor): Promise<Payment | undefined> {
    const rows = await executor.select().from(payments).where(eq(payments.billId, billId));
    return rows.find((p) => {
      const due = toCalendarDay(p.dueDate);
      return due.getFullYear() === day.getFullYear() && due.getMonth() === day.getMonth();
    });
  }

  private async savePaid(input: Omit<RecordPaymentInput, "queueNext">, executor: Executor): Promise<Payment> {
    const fields = {
      amount: input.amount,
      paidDate: input.paidDate,
      status: "paid" as const,
      confirmationNumber: input.confirmationNumber || null,
    };
    const day = toCalendarDay(input.dueDate);
    const existing = await this.findPaymentInMonth(input.billId, day, executor);
    const [saved] = existing
      ? await executor.update(payments).set(fields).where(eq(payments.id, existing.id)).returning()
      : await executor.insert(payments)
          .values({ billId: input.billId, dueDate: fromCalendarDay(day), notes: "", ...fields })
          .returning();
    return saved;
  }

  // Pays a cycle the client saw no row for. Safe to repeat: a retry, double
  // click or stale tab updates the same payment instead of adding another.
  async recordPayment(input: RecordPaymentInput): Promise<Payment> {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${RECORD_LOCK_KEY}, ${input.billId})`);
      const [bill] = await tx.select().from(bills).where(eq(bills.id, input.billId));
      if (!bill) throw new Error("Bill not found");
      const paid = await this.savePaid(input, tx);
      if (input.queueNext) await this.resetPayment(paid.id, tx);
      return paid;
    });
  }

  async updatePayment(id: number, updates: UpdatePaymentRequest): Promise<Payment> {
    const [updated] = await db.update(payments).set(updates).where(eq(payments.id, id)).returning();
    if (!updated) throw new Error("Payment not found");
    return updated;
  }

  async deletePayment(id: number): Promise<void> {
    await db.delete(payments).where(eq(payments.id, id));
  }

  async resetPayment(id: number, executor: Executor = db): Promise<Payment> {
    const [payment] = await executor.select().from(payments).where(eq(payments.id, id));
    if (!payment) throw new Error("Payment not found");

    const [existingUnpaid] = await executor.select().from(payments)
      .where(and(eq(payments.billId, payment.billId), ne(payments.status, "paid"), ne(payments.id, id)));
    if (existingUnpaid) {
      return existingUnpaid;
    }

    const [bill] = await executor.select().from(bills).where(eq(bills.id, payment.billId));
    if (!bill) throw new Error("Bill not found");

    const nextDueDate = getNextCycleDueDate(toCalendarDay(payment.dueDate), bill.frequency, bill.intervalYears, bill.intervalMonths, bill.dueDay);

    // Already paid ahead: that row is the next cycle.
    const existingNext = await this.findPaymentInMonth(payment.billId, nextDueDate, executor);
    if (existingNext) return existingNext;

    const [newPayment] = await executor.insert(payments).values({
      billId: payment.billId,
      amount: bill.defaultAmount,
      dueDate: fromCalendarDay(nextDueDate),
      status: "pending",
    }).returning();

    return newPayment;
  }

  async markPaidAndReset(id: number, updates: { amount: string; paidDate: Date; confirmationNumber?: string }): Promise<{ paid: Payment; next: Payment }> {
    return await db.transaction(async (tx) => {
      const [paid] = await tx.update(payments)
        .set({ amount: updates.amount, paidDate: updates.paidDate, status: "paid", notes: "", confirmationNumber: updates.confirmationNumber || null })
        .where(eq(payments.id, id))
        .returning();
      if (!paid) throw new Error("Payment not found");

      const next = await this.resetPayment(id, tx);
      return { paid, next };
    });
  }

  // Records a bill's last payment and ends the bill (e.g. a loan paid off):
  // the payment is marked paid, no next cycle is queued, any other unpaid
  // payment is dropped, and the bill is archived with endedAt set so it
  // leaves the active views but reads as "ended" rather than "deleted".
  async recordFinalPayment(billId: number, input: FinalPaymentInput): Promise<{ paid: Payment; bill: Bill }> {
    return await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(bills).where(eq(bills.id, billId));
      if (!existing) throw new Error("Bill not found");

      let paid: Payment | undefined;
      if (input.paymentId !== undefined) {
        [paid] = await tx.update(payments)
          .set({
            amount: input.amount,
            paidDate: input.paidDate,
            status: "paid",
            confirmationNumber: input.confirmationNumber || null,
          })
          .where(and(eq(payments.id, input.paymentId), eq(payments.billId, billId)))
          .returning();
        if (!paid) throw new Error("Payment not found");
      } else {
        paid = await this.savePaid({ billId, ...input }, tx);
      }

      await tx.delete(payments).where(and(
        eq(payments.billId, billId),
        ne(payments.status, "paid"),
        ne(payments.id, paid.id),
      ));

      const [bill] = await tx.update(bills)
        .set({ archived: true, endedAt: input.paidDate })
        .where(eq(bills.id, billId))
        .returning();

      return { paid, bill };
    });
  }

  // Undoes an ended bill (e.g. the final payment was recorded by mistake):
  // un-archives it and queues the cycle after its latest paid payment, the
  // same row "Reset for next cycle" would have created. Only ended bills
  // can be reopened; deleted (archived, never ended) bills cannot.
  async reopenBill(billId: number): Promise<Bill> {
    return await db.transaction(async (tx) => {
      const [bill] = await tx.update(bills)
        .set({ archived: false, endedAt: null })
        .where(and(eq(bills.id, billId), isNotNull(bills.endedAt)))
        .returning();
      if (!bill) throw new Error("Bill not found");

      const [latestPaid] = await tx.select().from(payments)
        .where(and(eq(payments.billId, billId), eq(payments.status, "paid")))
        .orderBy(desc(payments.dueDate))
        .limit(1);
      if (latestPaid) {
        await this.resetPayment(latestPaid.id, tx);
      } else {
        await this.queueFirstPayment(bill, tx);
      }
      return bill;
    });
  }

  async revertPayment(id: number): Promise<Payment> {
    return await db.transaction(async (tx) => {
      const [payment] = await tx.select().from(payments).where(eq(payments.id, id));
      if (!payment) throw new Error("Payment not found");

      const [bill] = await tx.select().from(bills).where(eq(bills.id, payment.billId));
      if (!bill) throw new Error("Bill not found");

      if (bill.isAutoPay) {
        throw new Error("Can't revert an Auto Pay bill's payment — turn off Auto Pay for this bill first, or it will be marked paid again automatically.");
      }

      // If this payment was previously marked paid with "reset for next
      // cycle", resetPayment() queued a pending payment for the next cycle.
      // There is no direct link between the two rows, so find it by the month
      // it should be in and remove it — mirroring what TEST_PLAN.md:55
      // documents as the expected Undo behavior. Matching the month rather
      // than the exact timestamp copes with rows written at different hours.
      const expectedNextDueDate = getNextCycleDueDate(toCalendarDay(payment.dueDate), bill.frequency, bill.intervalYears, bill.intervalMonths, bill.dueDay);
      const inNextMonth = await this.findPaymentInMonth(payment.billId, expectedNextDueDate, tx);
      const nextCyclePayment = inNextMonth?.status === "pending" ? inNextMonth : undefined;

      const [updated] = await tx.update(payments)
        .set({ status: "pending", paidDate: null })
        .where(eq(payments.id, id))
        .returning();

      if (nextCyclePayment) {
        await tx.delete(payments).where(eq(payments.id, nextCyclePayment.id));
      }

      return updated;
    });
  }

  async getBudgets(): Promise<CategoryBudget[]> {
    return await db.select().from(categoryBudgets);
  }

  async upsertBudget(category: string, monthlyLimit: string): Promise<CategoryBudget> {
    const [result] = await db
      .insert(categoryBudgets)
      .values({ category, monthlyLimit })
      .onConflictDoUpdate({
        target: categoryBudgets.category,
        set: { monthlyLimit },
      })
      .returning();
    return result;
  }

  async deleteBudget(id: number): Promise<void> {
    await db.delete(categoryBudgets).where(eq(categoryBudgets.id, id));
  }

  async getPaySchedule(): Promise<PaySchedule | undefined> {
    const [schedule] = await db.select().from(paySchedules).limit(1);
    return schedule;
  }

  async upsertPaySchedule(schedule: InsertPaySchedule): Promise<PaySchedule> {
    // Null out the fields the other schedule type owns so switching types
    // doesn't leave stale values behind (e.g. an old daysOfMonth surviving
    // a switch to "interval").
    const normalized: InsertPaySchedule =
      schedule.type === "interval"
        ? { type: "interval", anchorDate: schedule.anchorDate, intervalDays: schedule.intervalDays, daysOfMonth: null }
        : { type: "monthly", daysOfMonth: schedule.daysOfMonth, anchorDate: null, intervalDays: null };

    const existing = await this.getPaySchedule();
    if (existing) {
      const [updated] = await db.update(paySchedules).set(normalized).where(eq(paySchedules.id, existing.id)).returning();
      return updated;
    }
    const [created] = await db.insert(paySchedules).values(normalized).returning();
    return created;
  }
}

export const storage = new DatabaseStorage();
