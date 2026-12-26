import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, buildUrl } from "@shared/routes";
import { type InsertBill, type CreateBillRequest, type Bill, type Payment } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { toCalendarDateString } from "@/lib/calendar-date";
import { refreshAfterCreate } from "@/lib/refresh-after-create";

export function useBills() {
  return useQuery({
    queryKey: [api.bills.list.path],
    queryFn: async () => {
      const res = await fetch(api.bills.list.path);
      if (!res.ok) throw new Error("Failed to fetch bills");
      // endedAt is a calendar day (the final payment's paid date), so pin it
      // the same way payment dates are — see lib/calendar-date.ts.
      return api.bills.list.responses[200].parse(await res.json()).map((bill) =>
        bill.endedAt
          ? { ...bill, endedAt: toCalendarDateString(bill.endedAt) as unknown as Bill["endedAt"] }
          : bill
      );
    },
  });
}

export function useCreateBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (data: CreateBillRequest) => {
      const res = await fetch(api.bills.create.path, {
        method: api.bills.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || "Failed to create bill");
      }
      
      return api.bills.create.responses[201].parse(await res.json());
    },
    // Awaited so the add sheet closes only once Pay can see the queued payment.
    onSuccess: async () => {
      await refreshAfterCreate(queryClient);
      toast({
        title: "Bill Created",
        description: "Your new bill has been successfully added.",
      });
    },
    onError: (error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });
}

export function useUpdateBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({ id, data }: { id: number; data: Partial<InsertBill> }) => {
      const url = buildUrl(api.bills.update.path, { id });
      const res = await fetch(url, {
        method: api.bills.update.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) throw new Error("Failed to update bill");
      return api.bills.update.responses[200].parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.bills.list.path] });
      // Updating a bill's default amount also updates its pending payment
      // server-side (see server/storage.ts updateBill), so the payments
      // cache needs invalidating too, not just bills.
      queryClient.invalidateQueries({ queryKey: [api.payments.list.path] });
      toast({ title: "Bill Updated", description: "Changes have been saved." });
    },
  });
}

export function useDeleteBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (id: number) => {
      const url = buildUrl(api.bills.delete.path, { id });
      const res = await fetch(url, { method: api.bills.delete.method });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`${res.status} ${res.statusText}${text ? `: ${text.slice(0, 200)}` : ""}`);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.bills.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.payments.list.path] });
      toast({ title: "Bill Archived", description: "It's hidden from Summary and Year; its payment history is kept." });
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't archive bill", description: err.message, variant: "destructive" });
    },
  });
}

// Raw request (no hook) for the same reason as the ones in use-payments.ts:
// mark-paid-dialog fires its own combined toast after the request.
export async function recordFinalPaymentRequest(
  billId: number,
  data: { paymentId?: number; amount: string; paidDate: Date; dueDate: Date; confirmationNumber?: string }
): Promise<{ paid: Payment; bill: Bill }> {
  const res = await fetch(buildUrl(api.bills.finalPayment.path, { id: billId }), {
    method: api.bills.finalPayment.method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.message || "Failed to record final payment");
  }
  return api.bills.finalPayment.responses[200].parse(await res.json());
}

export function usePurgeBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(buildUrl(api.bills.purge.path, { id }), { method: api.bills.purge.method });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.message || "Failed to delete the bill");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [api.bills.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.payments.list.path] });
      toast({ title: "Bill Deleted", description: "The bill and its payments are gone for good." });
    },
    onError: (err: Error) => toast({ title: "Couldn't delete bill", description: err.message, variant: "destructive" }),
  });
}

export function useReopenBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(buildUrl(api.bills.reopen.path, { id }), { method: api.bills.reopen.method });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.message || "Failed to reopen bill");
      }
      return api.bills.reopen.responses[200].parse(await res.json());
    },
    onSuccess: (bill) => {
      queryClient.invalidateQueries({ queryKey: [api.bills.list.path] });
      queryClient.invalidateQueries({ queryKey: [api.payments.list.path] });
      toast({ title: "Bill Reopened", description: `${bill.name} is active again with its next cycle queued.` });
    },
    onError: (err: Error) => {
      toast({ title: "Couldn't reopen bill", description: err.message, variant: "destructive" });
    },
  });
}
