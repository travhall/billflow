import { describe, expect, it } from "vitest";
import type { PaySchedule } from "@shared/schema";
import { describeSchedule, paydaysFor } from "./pay-schedule";

// The API serializes the stored day as a UTC instant, which is the previous
// evening anywhere west of Greenwich.
const biweekly = {
  id: 1,
  type: "interval",
  anchorDate: "2026-12-18T00:00:00.000Z",
  intervalDays: 14,
  daysOfMonth: null,
} as unknown as PaySchedule;

describe("pay schedule anchor", () => {
  it("keeps the stored calendar day", () => {
    expect(paydaysFor(biweekly, "2026-12")).toEqual([new Date(2026, 11, 4), new Date(2026, 11, 18)]);
    expect(describeSchedule(biweekly)).toBe("Every 14 days, starting Dec 18");
  });

  it("has no paydays without a schedule", () => {
    expect(paydaysFor(undefined, "2026-12")).toEqual([]);
  });
});
