import { type Bill, type Payment } from "@shared/schema";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { EditBillDialog } from "@/components/edit-bill-dialog";
import { useMarkPaidDialog } from "@/components/mark-paid-dialog";
import { useDeleteBill, usePurgeBill } from "@/hooks/use-bills";
import { useDeletePayment, useRevertPayment } from "@/hooks/use-payments";
import { nextDue, paymentState } from "@/lib/year-model";
import { clsx } from "clsx";
import { format, parseISO } from "date-fns";
import { formatCurrency } from "@/lib/utils";
import { AUTO_BADGE, STATUS_BADGE } from "@/lib/status-style";
import { describeFrequency } from "@shared/date-utils";
import { CalendarCheck, TrendUp, Receipt, Clock } from "@phosphor-icons/react";
import {
  AreaChart,
  Area,
  XAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface BillHistorySheetProps {
  bill: Bill | null;
  payments: Payment[];
  open: boolean;
  onClose: () => void;
}

function TrendTooltip({ active, payload }: { active?: boolean; payload?: Array<{ value: number }> }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-card border border-border rounded-lg px-3 py-1.5 shadow-xl text-xs">
      <p className="font-display font-bold text-foreground">{formatCurrency(payload[0].value)}</p>
    </div>
  );
}

function ConfirmDelete({ title, description, trigger, onConfirm }: {
  title: string;
  description: string;
  trigger: React.ReactNode;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent className="border-border bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="border-border bg-background">Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={onConfirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function BillHistorySheet({ bill, payments, open, onClose }: BillHistorySheetProps) {
  const openPay = useMarkPaidDialog((s) => s.openDialog);
  const deleteBill = useDeleteBill();
  const revert = useRevertPayment();
  const removePayment = useDeletePayment();
  const purgeBill = usePurgeBill();
  if (!bill) return null;
  const today = new Date();

  const billPayments = payments
    .filter((p) => p.billId === bill.id)
    .sort((a, b) => new Date(b.dueDate).getTime() - new Date(a.dueDate).getTime());

  const paidPayments = billPayments.filter((p) => p.status === "paid");
  const totalPaid = paidPayments.reduce((sum, p) => sum + Number(p.amount), 0);
  const avgAmount = paidPayments.length > 0 ? totalPaid / paidPayments.length : Number(bill.defaultAmount);
  const lastPaid = paidPayments[0];
  const next = bill.archived ? null : nextDue(bill, payments, new Date());
  // Revert is refused for Auto Pay bills, so don't offer it.
  const undoId = !bill.archived && !bill.isAutoPay ? lastPaid?.id : undefined;

  // Spending trend: paid payments sorted oldest → newest
  const trendData = [...paidPayments]
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
    .map((p) => ({
      month: format(parseISO(p.dueDate as unknown as string), "MMM yy"),
      amount: Number(p.amount),
    }));

  const hasTrend = trendData.length >= 2;
  const trendDirection =
    hasTrend && trendData.length >= 2
      ? trendData[trendData.length - 1].amount - trendData[0].amount
      : 0;

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[420px] p-0 flex flex-col bg-background border-l border-border"
      >
        {/* Header */}
        <SheetHeader className="px-6 py-5 border-b border-border bg-muted/30 pr-12">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
              <Receipt className="w-5 h-5 text-mark" />
            </div>
            <div className="min-w-0">
              <SheetTitle className="text-xl font-display font-bold truncate">{bill.name}</SheetTitle>
              {/* A div, not the default paragraph: Badge renders divs. */}
              <SheetDescription asChild>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant="outline" className="text-xs font-normal">
                    {bill.category}
                  </Badge>
                  <Badge variant="outline" className="text-xs font-normal">
                    {describeFrequency(bill)}
                  </Badge>
                  {bill.isAutoPay && (
                    <Badge variant="outline" className={clsx("text-xs", AUTO_BADGE)}>
                      Auto Pay
                    </Badge>
                  )}
                </div>
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        {!bill.archived && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-6 py-3">
            {next && (
              <Button
                size="sm"
                className="coarse:h-11"
                onClick={() => {
                  onClose();
                  openPay(bill, next.dueDate, next.paymentId);
                }}
              >
                Pay {format(next.dueDate, "MMM d")} · {formatCurrency(next.amount)}
              </Button>
            )}
            <EditBillDialog
              bill={bill}
              currentPaidPayment={
                lastPaid
                  ? { id: lastPaid.id, amount: lastPaid.amount, dueDate: parseISO(lastPaid.dueDate as unknown as string) }
                  : null
              }
              trigger={<Button size="sm" variant="outline" className="coarse:h-11">Edit</Button>}
            />
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="ghost" className="ml-auto coarse:h-11">Archive</Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="border-border bg-card">
                <AlertDialogHeader>
                  <AlertDialogTitle>Archive Bill</AlertDialogTitle>
                  <AlertDialogDescription>
                    Archive "{bill.name}"? It'll be hidden from Summary and Year and stop generating new payments, but its payment history stays intact and stays visible in History.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="border-border bg-background">Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    onClick={() => deleteBill.mutate(bill.id, { onSuccess: onClose })}
                  >
                    Archive
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}

        {bill.archived && (
          <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-3">
            <p className="text-xs text-muted-foreground">{bill.endedAt ? "Ended" : "Archived"}</p>
            <ConfirmDelete
              title="Delete bill permanently"
              description={`Delete "${bill.name}" and its ${billPayments.length} payment record${billPayments.length === 1 ? "" : "s"}? They leave History and Analytics, and this can't be undone.`}
              onConfirm={() => purgeBill.mutate(bill.id, { onSuccess: onClose })}
              trigger={<Button size="sm" variant="ghost" className="text-destructive coarse:h-11">Delete permanently</Button>}
            />
          </div>
        )}

        {/* Stats */}
        <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
          <div className="px-4 py-4 text-center">
            <div className="flex justify-center mb-1">
              <CalendarCheck className="w-4 h-4 text-muted-foreground" />
            </div>
            <p className="text-xl font-display font-bold text-foreground">{paidPayments.length}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Payments</p>
          </div>
          <div className="px-4 py-4 text-center">
            <div className="flex justify-center mb-1">
              <TrendUp className="w-4 h-4 text-muted-foreground" />
            </div>
            <p className="text-xl font-display font-bold text-foreground">{formatCurrency(totalPaid)}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Total Paid</p>
          </div>
          <div className="px-4 py-4 text-center">
            <div className="flex justify-center mb-1">
              <Clock className="w-4 h-4 text-muted-foreground" />
            </div>
            <p className="text-xl font-display font-bold text-foreground">{formatCurrency(avgAmount)}</p>
            <p className="text-xs text-muted-foreground mt-0.5">Avg Amount</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Last paid callout */}
          {lastPaid && lastPaid.paidDate && (
            <div className="mx-6 mt-4 px-4 py-3 rounded-xl bg-muted border border-border flex items-center gap-3">
              <div className="w-2 h-2 rounded-full bg-paid shrink-0" />
              <p className="text-sm text-foreground">
                Last paid on{" "}
                <span className="font-semibold">
                  {format(parseISO(lastPaid.paidDate as unknown as string), "MMMM d, yyyy")}
                </span>
              </p>
            </div>
          )}

          {/* Spending trend chart */}
          {hasTrend && (
            <div className="mx-6 mt-4 p-4 rounded-xl bg-muted/30 border border-border">
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-semibold text-muted-foreground">
                  Amount trend
                </p>
                {trendDirection !== 0 && (
                  <span className={clsx(
                    "text-xs font-semibold",
                    "text-muted-foreground"
                  )}>
                    {trendDirection > 0 ? "↑" : "↓"} {formatCurrency(Math.abs(trendDirection))}
                  </span>
                )}
              </div>
              <ResponsiveContainer width="100%" height={80}>
                <AreaChart data={trendData} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                  <defs>
                    <linearGradient id={`trendGrad-${bill.id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="hsl(var(--brand))" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="hsl(var(--brand))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 9, fill: "hsl(var(--muted-foreground))" }}
                    axisLine={false}
                    tickLine={false}
                    interval="preserveStartEnd"
                  />
                  <Tooltip content={<TrendTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="amount"
                    stroke="hsl(var(--brand))"
                    strokeWidth={2}
                    fill={`url(#trendGrad-${bill.id})`}
                    dot={false}
                    activeDot={{ r: 4, fill: "hsl(var(--brand))" }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Payment history list */}
          <div className="px-6 pt-4 pb-2">
            <p className="text-sm font-semibold text-muted-foreground">Payment history</p>
          </div>

          {billPayments.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <Receipt className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">No payment records yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-border px-6">
              {billPayments.map((payment) => {
                const dueDate = parseISO(payment.dueDate as unknown as string);
                const paidDate = payment.paidDate
                  ? parseISO(payment.paidDate as unknown as string)
                  : null;
                const state = paymentState(payment, today);

                return (
                  <div key={payment.id} className="py-3.5 flex items-center gap-4">
                    <div className={clsx(
                      "w-2 h-2 rounded-full shrink-0",
                      state === "paid" ? "bg-paid" :
                      state === "overdue" ? "bg-due" : "bg-sel"
                    )} />

                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        {format(dueDate, "MMMM d, yyyy")}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {state === "paid" && paidDate
                          ? `Paid on ${format(paidDate, "MMM d, yyyy")}`
                          : state === "overdue"
                          ? "Overdue"
                          : "Pending"}
                      </p>
                      <div className="mt-1 flex gap-4">
                        {payment.id === undoId && (
                          <button
                            type="button"
                            onClick={() => revert.mutate({ bill, paymentId: payment.id })}
                            disabled={revert.isPending}
                            className="text-xs font-semibold text-mark underline-offset-2 hover:underline coarse:min-h-11"
                          >
                            Undo payment
                          </button>
                        )}
                        <ConfirmDelete
                          title="Delete payment"
                          description={`Delete the ${formatCurrency(Number(payment.amount))} record due ${format(dueDate, "MMMM d, yyyy")} for "${bill.name}"? This can't be undone.`}
                          onConfirm={() => removePayment.mutate(payment.id)}
                          trigger={
                            <button type="button" className="text-xs text-muted-foreground underline-offset-2 hover:text-destructive hover:underline coarse:min-h-11">
                              Delete<span className="sr-only"> payment due {format(dueDate, "MMMM d, yyyy")}</span>
                            </button>
                          }
                        />
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-sm font-display font-bold text-foreground">
                        {formatCurrency(Number(payment.amount))}
                      </p>
                      <Badge
                        variant="outline"
                        className={clsx(
                          "mt-1 text-xs font-semibold capitalize h-5 px-1.5",
                          STATUS_BADGE[state]
                        )}
                      >
                        {state}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
