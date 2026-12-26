import { usePayments } from "@/hooks/use-payments";
import { useBills } from "@/hooks/use-bills";
import { Layout } from "@/components/layout";
import { format, parseISO } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { clsx } from "clsx";
import { formatCurrency } from "@/lib/utils";
import { STATUS_BADGE } from "@/lib/status-style";
import { paymentState } from "@/lib/year-model";
import { BillHistorySheet } from "@/components/bill-history-sheet";
import { useState } from "react";
import { parseCalendarDate } from "@/lib/calendar-date";
import { DownloadSimple } from "@phosphor-icons/react";
import type { Payment, Bill } from "@shared/schema";

function exportToCSV(payments: Payment[], billMap: Map<number, Bill>) {
  const header = ["Bill Name", "Category", "Due Date", "Paid Date", "Amount", "Status"];
  const rows = [...payments]
    .sort((a, b) => {
      const dateA = a.paidDate ? new Date(a.paidDate).getTime() : 0;
      const dateB = b.paidDate ? new Date(b.paidDate).getTime() : 0;
      return dateB - dateA;
    })
    .map((p) => {
      const bill = billMap.get(p.billId);
      return [
        bill?.name ?? "Unknown",
        bill?.category ?? "Uncategorized",
        format(parseISO(p.dueDate as unknown as string), "yyyy-MM-dd"),
        p.paidDate ? format(parseISO(p.paidDate as unknown as string), "yyyy-MM-dd") : "",
        Number(p.amount).toFixed(2),
        p.status,
      ];
    });

  const csv = [header, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
    .join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `billflow-history-${format(new Date(), "yyyy-MM-dd")}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function History() {
  const { data: payments, isLoading: paymentsLoading } = usePayments();
  const { data: bills, isLoading: billsLoading } = useBills();
  const [openBillId, setOpenBillId] = useState<number | null>(null);

  if (paymentsLoading || billsLoading) {
    return (
      <Layout>
        <Skeleton className="h-12 w-48 mb-8" />
        <Skeleton className="h-[400px] w-full rounded-xl" />
      </Layout>
    );
  }

  const billMap = new Map(bills?.map(b => [b.id, b]));
  const paidPayments = (payments ?? []).filter(p => p.status === "paid");

  const sortedPayments = [...(payments ?? [])].sort((a, b) => {
    const dateA = a.paidDate ? new Date(a.paidDate).getTime() : 0;
    const dateB = b.paidDate ? new Date(b.paidDate).getTime() : 0;
    return dateB - dateA;
  });

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="space-y-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground">Payment History</h1>
            <p className="text-muted-foreground">
              {paidPayments.length} payment{paidPayments.length !== 1 ? "s" : ""} recorded
            </p>
          </div>
          {paidPayments.length > 0 && (
            <Button
              variant="outline"
              className="rounded-xl gap-2 shrink-0"
              onClick={() => exportToCSV(paidPayments, billMap)}
              data-testid="button-export-csv"
            >
              <DownloadSimple className="w-4 h-4" />
              Export CSV
            </Button>
          )}
        </div>

        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="font-semibold text-foreground">Bill Name</TableHead>
                <TableHead className="font-semibold text-foreground">Category</TableHead>
                <TableHead className="font-semibold text-foreground">Due Date</TableHead>
                <TableHead className="font-semibold text-foreground">Paid Date</TableHead>
                <TableHead className="font-semibold text-foreground text-right">Amount</TableHead>
                <TableHead className="font-semibold text-foreground">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedPayments.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-12 text-muted-foreground">
                    No payment history found.
                  </TableCell>
                </TableRow>
              ) : (
                sortedPayments.map((payment) => {
                  const bill = billMap.get(payment.billId);
                  const state = paymentState(payment, new Date());
                  return (
                    <TableRow key={payment.id} className="hover:bg-muted/30 transition-colors border-border/50">
                      <TableCell className="font-medium text-foreground">
                        <span className="flex items-center gap-2">
                          {bill ? (
                            <button type="button" onClick={() => setOpenBillId(bill.id)} className="text-left underline-offset-2 hover:underline coarse:min-h-11">
                              {bill.name}
                            </button>
                          ) : "Unknown Bill"}
                          {bill?.endedAt ? (
                            <Badge variant="outline" className="font-normal text-xs text-paid border-paid/30">
                              Ended {format(parseCalendarDate(bill.endedAt), "MMM yyyy")}
                            </Badge>
                          ) : bill?.archived && (
                            <Badge variant="outline" className="font-normal text-xs text-muted-foreground">
                              Archived
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-normal text-muted-foreground">
                          {bill?.category || "Uncategorized"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {format(parseISO(payment.dueDate as unknown as string), "MMM d, yyyy")}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {payment.paidDate
                          ? format(parseISO(payment.paidDate as unknown as string), "MMM d, yyyy")
                          : "—"}
                        {payment.confirmationNumber && (
                          <div className="text-xs text-muted-foreground">
                            Conf# {payment.confirmationNumber}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right font-display font-bold text-foreground">
                        {formatCurrency(Number(payment.amount))}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={clsx(
                            "text-xs font-semibold capitalize",
                            STATUS_BADGE[state]
                          )}
                        >
                          {state}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </motion.div>
      <BillHistorySheet
        bill={bills?.find(b => b.id === openBillId) ?? null}
        payments={payments ?? []}
        open={openBillId !== null}
        onClose={() => setOpenBillId(null)}
      />
    </Layout>
  );
}
