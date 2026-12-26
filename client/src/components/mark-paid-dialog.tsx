import { create } from "zustand";
import { type Bill, type Payment } from "@shared/schema";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { ToastAction } from "@/components/ui/toast";
import { useMediaQuery } from "@/hooks/use-media-query";
import { canOfferUndo, undoPayment } from "@/lib/undo-payment";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useState, useEffect, useRef } from "react";
import { createPaymentRequest, updatePaymentRequest, markPaidAndResetRequest, resetPaymentRequest } from "@/hooks/use-payments";
import { recordFinalPaymentRequest } from "@/hooks/use-bills";
import { queryClient } from "@/lib/queryClient";
import { api } from "@shared/routes";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { toCalendarDateString } from "@/lib/calendar-date";

interface MarkPaidState {
  isOpen: boolean;
  bill: Bill | null;
  dueDate: Date | null;
  paymentId: number | undefined;
  /** The button that asked, so wide screens can open beside it. */
  anchor: HTMLElement | null;
  openDialog: (bill: Bill, dueDate: Date, paymentId?: number, anchor?: HTMLElement) => void;
  closeDialog: () => void;
}

export const useMarkPaidDialog = create<MarkPaidState>((set) => ({
  isOpen: false,
  bill: null,
  dueDate: null,
  paymentId: undefined,
  anchor: null,
  openDialog: (bill, dueDate, paymentId, anchor) => set({ isOpen: true, bill, dueDate, paymentId, anchor: anchor ?? null }),
  closeDialog: () => set({ isOpen: false, bill: null, dueDate: null, paymentId: undefined, anchor: null }),
}));

export function MarkPaidDialog() {
  const { isOpen, bill, dueDate, paymentId, anchor, closeDialog } = useMarkPaidDialog();
  const wide = useMediaQuery("(min-width: 640px)");
  const { toast } = useToast();

  const [amount, setAmount] = useState("");
  const [paidDate, setPaidDate] = useState("");
  const [confirmationNumber, setConfirmationNumber] = useState("");
  // What happens once this payment is recorded.
  const [afterPay, setAfterPay] = useState<"next" | "none" | "final">("next");
  const [isPending, setIsPending] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const anchorRect = useRef<DOMRect | null>(null);
  const resetCycle = afterPay === "next";
  const isFinal = afterPay === "final";

  useEffect(() => {
    if (isOpen && bill) {
      setAmount(bill.defaultAmount);
      // The local calendar day: toISOString() is UTC and prefills tomorrow after ~6pm in US time zones.
      setPaidDate(format(new Date(), "yyyy-MM-dd"));
      setConfirmationNumber("");
      setAfterPay("next");
      setShowErrors(false);
    }
  }, [isOpen, bill]);

  if (!bill || !dueDate) return null;

  const amountValid = Number.isFinite(Number(amount)) && Number(amount) > 0;
  const nextLabel = bill.frequency === "yearly"
    ? (bill.intervalYears && bill.intervalYears > 1 ? `${bill.intervalYears}-year` : "annual")
    : (bill.intervalMonths && bill.intervalMonths > 1 ? `${bill.intervalMonths}-month` : "monthly");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amountValid || !paidDate) {
      setShowErrors(true);
      return;
    }

    setIsPending(true);

    // Snapshot for rollback on error
    const previousPayments = queryClient.getQueryData<Payment[]>([api.payments.list.path]);

    // Optimistic update — mark the payment as paid immediately in the cache
    if (paymentId && previousPayments) {
      queryClient.setQueryData<Payment[]>([api.payments.list.path], (old) =>
        old?.map((p) =>
          p.id === paymentId
            ? { ...p, status: "paid" as const, paidDate: toCalendarDateString(new Date(paidDate)) as unknown as Date }
            : p
        ) ?? []
      );
    }

    try {
      if (isFinal) {
        // One atomic request: marks (or records) the payment paid and ends
        // the bill, with no next cycle queued.
        await recordFinalPaymentRequest(bill.id, {
          paymentId,
          amount,
          paidDate: new Date(paidDate),
          dueDate,
          confirmationNumber: confirmationNumber || undefined,
        });
        queryClient.invalidateQueries({ queryKey: [api.payments.list.path] });
        queryClient.invalidateQueries({ queryKey: [api.bills.list.path] });
        toast({
          title: "Final Payment Recorded",
          description: `${bill.name} has ended. Its payment history stays in History and Analytics.`,
        });
        closeDialog();
        return;
      }

      let savedPaymentId: number;

      if (!paymentId) {
        // No existing payment record — create it first (unavoidable second
        // request, since there's no id yet to mark-paid-and-reset against).
        const created = await createPaymentRequest({
          billId: bill.id,
          amount,
          dueDate,
          paidDate: new Date(paidDate),
          status: "paid",
          notes: "",
          confirmationNumber: confirmationNumber || null,
        });
        savedPaymentId = created.id;

        if (resetCycle) {
          await resetPaymentRequest(savedPaymentId);
        }
      } else {
        // Existing pending payment — mark paid and (optionally) reset in one
        // atomic server-side transaction.
        savedPaymentId = paymentId;
        if (resetCycle) {
          await markPaidAndResetRequest(savedPaymentId, {
            amount,
            paidDate: new Date(paidDate),
            confirmationNumber: confirmationNumber || undefined,
          });
        } else {
          await updatePaymentRequest(savedPaymentId, {
            amount,
            paidDate: new Date(paidDate),
            status: "paid",
            notes: "",
            confirmationNumber: confirmationNumber || null,
          });
        }
      }

      queryClient.invalidateQueries({ queryKey: [api.payments.list.path] });

      const original = previousPayments?.find((p) => p.id === paymentId);
      const undoable = paymentId && original && canOfferUndo(bill, previousPayments!, paymentId, afterPay);
      toast({
        title: "Payment Recorded",
        description: resetCycle
          ? "Bill marked as paid and reset for next cycle."
          : "The bill has been marked as paid.",
        action: undoable ? (
          <ToastAction
            altText={`Undo the ${bill.name} payment`}
            onClick={() => {
              undoPayment(paymentId, { amount: original.amount, confirmationNumber: original.confirmationNumber })
                .catch((err: Error) => toast({ title: "Couldn't undo", description: err.message, variant: "destructive" }))
                .finally(() => queryClient.invalidateQueries({ queryKey: [api.payments.list.path] }));
            }}
          >
            Undo
          </ToastAction>
        ) : undefined,
      });
      closeDialog();
    } catch (err) {
      // Rollback optimistic update on failure
      if (previousPayments) {
        queryClient.setQueryData([api.payments.list.path], previousPayments);
      }
      toast({
        title: "Couldn't record the payment",
        description: err instanceof Error && err.message
          ? `${err.message} Check the details and try again.`
          : "Couldn't reach the server. Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setIsPending(false);
    }
  };

  const title = "Mark as Paid";
  const summary = (
    <>Confirm payment details for <strong>{bill.name}</strong> due on {format(dueDate, "MMMM do")}.</>
  );
  const form = (
        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-2">
            <Label htmlFor="amount">Amount Paid</Label>
            <div className="relative">
              <span className="absolute left-3 top-2.5 text-muted-foreground" aria-hidden="true">$</span>
              <Input
                id="amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                required
                aria-invalid={showErrors && !amountValid}
                aria-describedby={showErrors && !amountValid ? "amount-error" : undefined}
                className="pl-7 rounded-xl"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            {showErrors && !amountValid && (
              <p id="amount-error" role="alert" className="text-xs text-destructive">Enter an amount greater than $0.00.</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="date">Date Paid</Label>
            <Input
              id="date"
              type="date"
              className="rounded-xl"
              value={paidDate}
              onChange={(e) => setPaidDate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmation-number">Confirmation Number <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Input
              id="confirmation-number"
              type="text"
              className="rounded-xl"
              value={confirmationNumber}
              onChange={(e) => setConfirmationNumber(e.target.value)}
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground mb-2">After this payment</legend>
            <RadioGroup value={afterPay} onValueChange={(v) => setAfterPay(v as "next" | "none" | "final")} className="gap-2">
              {([
                { value: "next", label: `Queue the next ${nextLabel} payment`, hint: "The usual choice: the bill carries on." },
                { value: "none", label: "Don't queue another payment", hint: "Record this one only; the bill stays active." },
                { value: "final", label: "This was the final payment", hint: "End this bill. It leaves your active bills; its history is kept." },
              ] as const).map((opt) => (
                <label
                  key={opt.value}
                  htmlFor={`after-pay-${opt.value}`}
                  className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 cursor-pointer has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <RadioGroupItem
                    id={`after-pay-${opt.value}`}
                    value={opt.value}
                    className="mt-0.5"
                    data-testid={`radio-after-pay-${opt.value}`}
                  />
                  <span>
                    <span className="block text-sm font-medium text-foreground">{opt.label}</span>
                    <span className="block text-xs text-muted-foreground mt-0.5">{opt.hint}</span>
                  </span>
                </label>
              ))}
            </RadioGroup>
          </fieldset>

          <div className="pt-1 flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeDialog} className="rounded-xl">Cancel</Button>
            <Button
              type="submit"
              className="rounded-xl coarse:h-11"
              disabled={isPending}
            >
              {isPending ? "Saving..." : isFinal ? "Confirm Final Payment" : "Confirm Payment"}
            </Button>
          </div>
        </form>
  );
  const onOpenChange = (open: boolean) => { if (!open) closeDialog(); };

  if (!wide) {
    return (
      <Drawer open={isOpen} onOpenChange={onOpenChange}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>{title}</DrawerTitle>
            <DrawerDescription>{summary}</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-6">{form}</div>
        </DrawerContent>
      </Drawer>
    );
  }

  if (anchor) {
    // Saving removes the row's Pay button before the popover closes, so hold its last position.
    const virtualAnchor = {
      getBoundingClientRect: () => {
        if (anchor.isConnected) anchorRect.current = anchor.getBoundingClientRect();
        return anchorRect.current ?? anchor.getBoundingClientRect();
      },
    };
    return (
      <Popover open={isOpen} onOpenChange={onOpenChange} modal>
        <PopoverAnchor virtualRef={{ current: virtualAnchor }} />
        <PopoverContent
          side="left"
          collisionPadding={8}
          onCloseAutoFocus={event => {
            // There is no PopoverTrigger to return to. A paid row's button is gone, so use the heading.
            event.preventDefault();
            (anchor.isConnected ? anchor : document.querySelector<HTMLElement>("main h1"))?.focus();
          }}
          aria-label={`${title}: ${bill.name}`}
          className="max-h-[var(--radix-popover-content-available-height)] w-[380px] overflow-y-auto rounded-xl"
        >
          <p className="font-bold">{title}</p>
          <p className="text-sm text-muted-foreground">{summary}</p>
          {form}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-xl bg-card sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>
        {form}
      </DialogContent>
    </Dialog>
  );
}
