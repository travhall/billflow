import { describe, expect, it } from "vitest";
import { parseISO } from "date-fns";
import { normalizePaymentDates, parseCalendarDate, toCalendarDateString } from "./calendar-date";
import { getBillCycleStatus } from "./bill-status";
import type { Bill, Payment } from "@shared/schema";

// Parsed back through parseISO (as every consumer does), the result must be
// local midnight of the intended day no matter what hour/zone it was stored at.
const day = (iso: string) => parseISO(toCalendarDateString(iso)).getTime();

describe("toCalendarDateString", () => {
  it("keeps UTC-midnight rows on their intended day (deployed server)", () => {
    expect(day("2027-01-01T00:00:00.000Z")).toBe(new Date(2027, 0, 1).getTime());
  });

  it("keeps US-local-midnight rows on their intended day (05:00/06:00 UTC)", () => {
    expect(day("2026-10-01T05:00:00.000Z")).toBe(new Date(2026, 9, 1).getTime());
    expect(day("2026-12-01T06:00:00.000Z")).toBe(new Date(2026, 11, 1).getTime());
  });

  it("passes unparseable values through untouched", () => {
    expect(toCalendarDateString("nope")).toBe("nope");
  });
});

describe("parseCalendarDate", () => {
  it("returns local midnight of the stored day for a UTC-midnight endedAt", () => {
    expect(parseCalendarDate("2026-12-17T00:00:00.000Z").getTime()).toBe(new Date(2026, 11, 17).getTime());
  });

  it("does not slip into the previous month for a bill ended on the 1st", () => {
    const d = parseCalendarDate("2026-12-01T00:00:00.000Z");
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(1);
  });
});

describe("mortgage regression: paid Dec 1 + pending Jan 1 stored at UTC midnight", () => {
  const bill = { id: 1, frequency: "monthly", dueDay: 1, isAutoPay: false } as unknown as Bill;
  const row = (id: number, dueDate: string, status: "paid" | "pending") =>
    normalizePaymentDates({ id, billId: 1, amount: "2500", dueDate, paidDate: null, status } as unknown as Payment);

  it("reads December as paid and shows Jan 1 as the next due date", () => {
    const payments = [row(92, "2026-12-01T00:00:00.000Z", "paid"), row(102, "2027-01-01T00:00:00.000Z", "pending")];
    const result = getBillCycleStatus(bill, payments, new Date(2026, 11, 14));
    expect(result.status).toBe("paid");
    expect(result.nextCycle?.dueDate.getTime()).toBe(new Date(2027, 0, 1).getTime());
  });
});
