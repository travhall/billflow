import { describe, it, expect } from "vitest";
import { getDueDateForMonth, getNextCycleDueDate, getNextOccurrenceDueDate, isEveryMonth, describeFrequency, getPaydaysInMonth, toCalendarDay, fromCalendarDay } from "./date-utils";

describe("getNextCycleDueDate", () => {
  it("clamps Jan 31 monthly rollover to Feb 28 in a non-leap year", () => {
    const next = getNextCycleDueDate(new Date(2026, 0, 31), "monthly");
    expect(next.getMonth()).toBe(1);
    expect(next.getDate()).toBe(28);
  });

  it("clamps Jan 31 monthly rollover to Feb 29 in a leap year", () => {
    const next = getNextCycleDueDate(new Date(2028, 0, 31), "monthly");
    expect(next.getMonth()).toBe(1);
    expect(next.getDate()).toBe(29);
  });

  it("rolls a multi-year yearly bill forward by intervalYears, not 1", () => {
    const next = getNextCycleDueDate(new Date(2028, 0, 15), "yearly", 5);
    expect(next.getFullYear()).toBe(2033);
    expect(next.getMonth()).toBe(0);
    expect(next.getDate()).toBe(15);
  });

  it("defaults to +1 year when intervalYears is null/undefined", () => {
    const next = getNextCycleDueDate(new Date(2028, 0, 15), "yearly", null);
    expect(next.getFullYear()).toBe(2029);
  });
});

describe("getNextCycleDueDate with the bill's due day", () => {
  it("returns to the 31st after a short month", () => {
    const feb = getNextCycleDueDate(new Date(2027, 0, 31), "monthly", null, null, 31);
    expect(feb).toEqual(new Date(2027, 1, 28));
    expect(getNextCycleDueDate(feb, "monthly", null, null, 31)).toEqual(new Date(2027, 2, 31));
  });

  it("returns a yearly Feb 29 bill to the 29th in a leap year", () => {
    expect(getNextCycleDueDate(new Date(2027, 1, 28), "yearly", 1, null, 29)).toEqual(new Date(2028, 1, 29));
  });
});

describe("calendar days", () => {
  it("reads a stored timestamp as its UTC calendar day", () => {
    expect(toCalendarDay(new Date(Date.UTC(2027, 0, 1)))).toEqual(new Date(2027, 0, 1));
    expect(toCalendarDay(new Date(Date.UTC(2027, 0, 1, 6)))).toEqual(new Date(2027, 0, 1));
  });

  it("stores a calendar day at UTC midnight", () => {
    expect(fromCalendarDay(new Date(2027, 0, 1)).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("getPaydaysInMonth", () => {
  it("lists a day once when two paydays clamp to the end of February", () => {
    const paydays = getPaydaysInMonth({ type: "monthly", daysOfMonth: [30, 31] }, 2027, 1);
    expect(paydays).toEqual([new Date(2027, 1, 28)]);
  });
});

describe("getDueDateForMonth", () => {
  it("clamps dueDay 31 to the last day of a 30-day month", () => {
    const due = getDueDateForMonth({ frequency: "monthly", dueDay: 31 }, new Date(2026, 3, 1));
    expect(due?.getDate()).toBe(30);
  });

  it("returns the due date in a multi-year bill's occurrence year", () => {
    const bill = { frequency: "yearly" as const, dueDay: 15, dueMonth: 1, intervalYears: 5, anchorYear: 2028 };
    const due = getDueDateForMonth(bill, new Date(2028, 0, 1));
    expect(due?.getFullYear()).toBe(2028);
    expect(due?.getMonth()).toBe(0);
    expect(due?.getDate()).toBe(15);
  });

  it("returns null for a non-occurrence year of a multi-year bill", () => {
    const bill = { frequency: "yearly" as const, dueDay: 15, dueMonth: 1, intervalYears: 5, anchorYear: 2028 };
    expect(getDueDateForMonth(bill, new Date(2030, 0, 1))).toBeNull();
    expect(getDueDateForMonth(bill, new Date(2033, 0, 1))).not.toBeNull();
  });
});

describe("every-N-months bills", () => {
  // Semi-annual: first due Jan 15, 2027, then every 6 months (Jul, Jan, ...).
  const semiAnnual = { frequency: "monthly" as const, dueDay: 15, intervalMonths: 6, dueMonth: 1, anchorYear: 2027 };

  it("rolls the next cycle forward by intervalMonths, crossing the year", () => {
    const next = getNextCycleDueDate(new Date(2027, 6, 15), "monthly", null, 6);
    expect(next).toEqual(new Date(2028, 0, 15));
  });

  it("clamps the day when rolling into a shorter month", () => {
    const next = getNextCycleDueDate(new Date(2027, 7, 31), "monthly", null, 6);
    expect(next).toEqual(new Date(2028, 1, 29));
  });

  it("returns a due date only in occurrence months", () => {
    expect(getDueDateForMonth(semiAnnual, new Date(2027, 0, 1))).toEqual(new Date(2027, 0, 15));
    expect(getDueDateForMonth(semiAnnual, new Date(2027, 6, 1))).toEqual(new Date(2027, 6, 15));
    expect(getDueDateForMonth(semiAnnual, new Date(2027, 3, 1))).toBeNull();
    expect(getDueDateForMonth(semiAnnual, new Date(2026, 6, 1))).toBeNull(); // before the first due month
  });

  it("walks forward to the next occurrence", () => {
    expect(getNextOccurrenceDueDate(semiAnnual, new Date(2026, 11, 5))).toEqual(new Date(2027, 0, 15));
    expect(getNextOccurrenceDueDate(semiAnnual, new Date(2027, 2, 10))).toEqual(new Date(2027, 6, 15));
    expect(getNextOccurrenceDueDate(semiAnnual, new Date(2027, 8, 1))).toEqual(new Date(2028, 0, 15));
  });

  it("treats intervalMonths null/1 as every month", () => {
    const monthly = { frequency: "monthly" as const, dueDay: 15, intervalMonths: 1, dueMonth: 1, anchorYear: 2027 };
    expect(getDueDateForMonth(monthly, new Date(2027, 3, 1))).toEqual(new Date(2027, 3, 15));
    expect(isEveryMonth(monthly)).toBe(true);
    expect(isEveryMonth(semiAnnual)).toBe(false);
    expect(isEveryMonth({ frequency: "yearly" })).toBe(false);
  });

  it("describes the schedule", () => {
    expect(describeFrequency(semiAnnual)).toBe("Every 6 months");
    expect(describeFrequency({ frequency: "monthly" })).toBe("Monthly");
    expect(describeFrequency({ frequency: "yearly", intervalYears: 2 })).toBe("Every 2 years");
  });
});
