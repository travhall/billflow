import { buildUrl } from "@shared/routes";
import type { Bill, Payment } from "@shared/schema";
import { updatePaymentRequest } from "@/hooks/use-payments";

/**
 * Undo is only offered when it can put the data back exactly. `payments` is
 * the list from before the payment was recorded.
 */
export function canOfferUndo(
  bill: Bill,
  payments: Payment[],
  paymentId: number,
  after: "next" | "none" | "final",
): boolean {
  // Auto Pay would claim it again, and a final payment also ends the bill.
  if (bill.isAutoPay || after === "final") return false;
  const original = payments.find(p => p.id === paymentId);
  // Paying clears notes, and no original row means there is nothing to go back to.
  if (!original || original.notes) return false;
  // Revert deletes the pending row at the next due date, which must be one paying created.
  return !payments.some(p => p.billId === bill.id && p.id !== paymentId && p.status !== "paid");
}

export async function undoPayment(
  paymentId: number,
  previous: { amount: string; confirmationNumber: string | null },
): Promise<void> {
  const res = await fetch(buildUrl("/api/payments/:id/revert", { id: paymentId }), { method: "POST" });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Failed to undo the payment");
  }
  try {
    await updatePaymentRequest(paymentId, previous);
  } catch {
    throw new Error("The payment was undone, but the amount may need correcting.");
  }
}

/** Undo from the bill sheet: a pending payment carries the bill's usual amount and no confirmation. */
export function undoToDefault(bill: Bill, paymentId: number): Promise<void> {
  return undoPayment(paymentId, { amount: bill.defaultAmount, confirmationNumber: null });
}
