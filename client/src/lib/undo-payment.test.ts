import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bill, Payment } from "@shared/schema";
import { canOfferUndo, undoPayment, undoToDefault } from "./undo-payment";

const bill = (over: Partial<Bill> = {}) => ({ id: 1, isAutoPay: false, ...over }) as unknown as Bill;
const pay = (over: Record<string, unknown> = {}) =>
  ({ id: 7, billId: 1, status: "pending", notes: null, ...over }) as unknown as Payment;

describe("canOfferUndo", () => {
  it.each(["next", "none"] as const)("offers it for an ordinary bill paid with '%s'", after => {
    expect(canOfferUndo(bill(), [pay()], 7, after)).toBe(true);
  });

  it("ignores earlier paid rows and other bills", () => {
    const payments = [pay(), pay({ id: 8, status: "paid" }), pay({ id: 9, billId: 2 })];
    expect(canOfferUndo(bill(), payments, 7, "next")).toBe(true);
  });

  it("never for Auto Pay", () => {
    expect(canOfferUndo(bill({ isAutoPay: true }), [pay()], 7, "next")).toBe(false);
  });

  it("never for a final payment", () => {
    expect(canOfferUndo(bill(), [pay()], 7, "final")).toBe(false);
  });

  it("not when another unpaid payment already existed, since revert could delete it", () => {
    expect(canOfferUndo(bill(), [pay(), pay({ id: 8 })], 7, "next")).toBe(false);
  });

  it("not when the payment can't be put back as it was", () => {
    expect(canOfferUndo(bill(), [pay({ notes: "from import" })], 7, "next")).toBe(false);
    expect(canOfferUndo(bill(), [], 7, "next")).toBe(false);
  });
});

describe("undoPayment", () => {
  afterEach(() => vi.unstubAllGlobals());

  const saved = {
    id: 7, billId: 1, amount: "40", dueDate: "2030-06-01T00:00:00.000Z",
    paidDate: null, status: "pending", notes: "", confirmationNumber: null,
  };
  const reply = (ok: boolean) => ({ ok, status: ok ? 200 : 500, json: async () => (ok ? saved : { message: "nope" }) });

  it("reverts, then restores the old amount and confirmation", async () => {
    const fetch = vi.fn().mockResolvedValue(reply(true));
    vi.stubGlobal("fetch", fetch);

    await undoPayment(7, { amount: "40", confirmationNumber: null });

    expect(fetch.mock.calls[0][0]).toBe("/api/payments/7/revert");
    expect(fetch.mock.calls[1][0]).toBe("/api/payments/7");
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ amount: "40", confirmationNumber: null });
  });

  it("says when the payment was undone but the amount was not restored", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(reply(true)).mockResolvedValue(reply(false)));

    await expect(undoPayment(7, { amount: "40", confirmationNumber: null })).rejects.toThrow("amount may need correcting");
  });

  it("undoes from the bill sheet back to the bill's usual amount", async () => {
    const fetch = vi.fn().mockResolvedValue(reply(true));
    vi.stubGlobal("fetch", fetch);

    await undoToDefault(bill({ defaultAmount: "100" }), 7);

    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ amount: "100", confirmationNumber: null });
  });

  it("changes nothing else when the revert is refused", async () => {
    const fetch = vi.fn().mockResolvedValue(reply(false));
    vi.stubGlobal("fetch", fetch);

    await expect(undoPayment(7, { amount: "40", confirmationNumber: null })).rejects.toThrow("nope");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
