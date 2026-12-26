import { undoToDefault } from "@/lib/undo-payment";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl } from "@shared/routes";
import { type InsertPayment, type Payment, type Bill } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { normalizePaymentDates } from "@/lib/calendar-date";

export function usePayments() {
  return useQuery({
    queryKey: [api.payments.list.path],
    queryFn: async () => {
      const res = await fetch(api.payments.list.path);
      if (!res.ok) throw new Error("Failed to fetch payments");
      return api.payments.list.responses[200].parse(await res.json()).map(normalizePaymentDates);
    },
  });
}

// Raw request functions below (recordPaymentRequest, updatePaymentRequest,
// markPaidAndResetRequest) are the single source of truth for hitting these
// endpoints. They have no standalone hook wrapper because their only caller
// (mark-paid-dialog) fires its own combined toast — a wrapper hook's own
// per-request toast would show alongside it.
export async function recordPaymentRequest(data: {
  billId: number;
  amount: string;
  dueDate: Date;
  paidDate: Date;
  confirmationNumber?: string;
  queueNext: boolean;
}): Promise<Payment> {
  const res = await fetch(api.payments.record.path, {
    method: api.payments.record.method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Failed to record payment");
  }
  return api.payments.record.responses[200].parse(await res.json());
}

export async function updatePaymentRequest(id: number, data: Partial<InsertPayment>): Promise<Payment> {
  const res = await fetch(buildUrl(api.payments.update.path, { id }), {
    method: api.payments.update.method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Failed to update payment");
  }
  return api.payments.update.responses[200].parse(await res.json());
}

export async function markPaidAndResetRequest(
  id: number,
  data: { amount: string; paidDate: Date; confirmationNumber?: string }
): Promise<{ paid: Payment; next: Payment }> {
  const res = await fetch(buildUrl("/api/payments/:id/mark-paid-and-reset", { id }), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const error = await res.json();
    throw new Error(error.message || "Failed to record payment");
  }
  return await res.json();
}

export function useDeletePayment() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(buildUrl(api.payments.delete.path, { id }), { method: api.payments.delete.method });
      if (!res.ok) throw new Error("Failed to delete the payment");
    },
    onSuccess: () => toast({ title: "Payment Deleted", description: "It's gone from History and totals." }),
    onError: (error: Error) => toast({ title: "Couldn't delete payment", description: error.message, variant: "destructive" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [api.payments.list.path] }),
  });
}

export function useRevertPayment() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: ({ bill, paymentId }: { bill: Bill; paymentId: number }) => undoToDefault(bill, paymentId),
    onSuccess: () => {
      toast({
        title: "Reverted",
        description: "Payment has been marked as pending again.",
      });
    },
    onError: (error) => {
      toast({
        title: "Couldn't revert payment",
        description: error.message,
        variant: "destructive",
      });
    },
    // A half-done undo still changed the payment, so refresh either way.
    onSettled: () => queryClient.invalidateQueries({ queryKey: [api.payments.list.path] }),
  });
}
