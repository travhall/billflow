import { useMemo, useState } from "react";
import { addMonths, format, parseISO, startOfDay, startOfMonth } from "date-fns";
import type { Bill } from "@shared/schema";
import { BillHistorySheet } from "@/components/bill-history-sheet";
import { useCreateBillStore } from "@/components/create-bill-dialog";
import { Layout } from "@/components/layout";
import { useMarkPaidDialog } from "@/components/mark-paid-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { YearGrid } from "@/components/year/year-grid";
import { useBills } from "@/hooks/use-bills";
import { usePaySchedule } from "@/hooks/use-pay-schedule";
import { usePayments } from "@/hooks/use-payments";
import { formatCurrency } from "@/lib/utils";
import { buildRows, monthSummary, setAsidePerMonth, windowMonths } from "@/lib/year-model";

const LEGEND = [
  { label: "Paid, darker is high for that bill", swatch: "bg-paid/25" },
  { label: "Due within 7 days", swatch: "bg-primary" },
  { label: "To pay", swatch: "border-[1.5px] border-sel" },
  { label: "Expected", swatch: "border border-dashed border-muted-foreground" },
  { label: "! Overdue", swatch: "border-[1.5px] border-due" },
];

export default function Year() {
  const billsQuery = useBills();
  const paymentsQuery = usePayments();
  const { data: schedule } = usePaySchedule();
  const openPay = useMarkPaidDialog(s => s.openDialog);
  const openAddBill = useCreateBillStore(s => s.openDialog);
  const [historyBill, setHistoryBill] = useState<Bill | null>(null);

  const bills = billsQuery.data;
  const payments = paymentsQuery.data;
  const todayTime = startOfDay(new Date()).getTime();
  const today = useMemo(() => new Date(todayTime), [todayTime]);
  const rows = useMemo(() => buildRows(bills ?? [], payments ?? [], today), [bills, payments, today]);

  if (billsQuery.isError || paymentsQuery.isError) {
    return (
      <Layout>
        <div className="rounded-xl border border-border bg-card p-6 text-center">
          <p className="mb-3 font-medium">Your bills didn't load.</p>
          <Button onClick={() => { billsQuery.refetch(); paymentsQuery.refetch(); }}>Try again</Button>
        </div>
      </Layout>
    );
  }

  if (!bills || !payments) {
    return (
      <Layout>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 rounded-xl" />
      </Layout>
    );
  }

  if (!rows.length && !bills.some(b => !b.archived)) {
    return (
      <Layout>
        <div className="py-20 text-center">
          <Button onClick={openAddBill}>Add your first bill</Button>
        </div>
      </Layout>
    );
  }

  const months = windowMonths(today);
  const current = format(today, "yyyy-MM");
  const next = addMonths(startOfMonth(today), 1);
  const thisMonth = monthSummary(rows, current, today);
  const nextMonth = monthSummary(rows, format(next, "yyyy-MM"), today);
  const range = `${format(parseISO(`${months[0]}-01`), "MMM yyyy")} – ${format(parseISO(`${months[months.length - 1]}-01`), "MMM yyyy")}`;

  return (
    <Layout>
      <div>
        <h1 tabIndex={-1} className="outline-none text-[21px] font-bold leading-tight min-[520px]:text-2xl">{range}</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          <b className="text-foreground">{formatCurrency(thisMonth.unpaid)}</b> left in {format(today, "MMMM")}
          {thisMonth.carried > 0 && ` (${formatCurrency(thisMonth.carried)} overdue from earlier)`} ·{" "}
          <b className="text-foreground">{formatCurrency(nextMonth.unpaid)}</b> open in {format(next, "MMMM")} ·{" "}
          <b className="text-foreground">{formatCurrency(setAsidePerMonth(bills))}</b> a month covers yearly bills
        </p>
      </div>

      <YearGrid
        months={months}
        current={current}
        rows={rows}
        schedule={schedule}
        onPay={(row, anchor) => openPay(row.bill, row.dueDate, row.paymentId, anchor)}
        onOpen={setHistoryBill}
      />

      <ul className="!mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        {LEGEND.map(({ label, swatch }) => (
          <li key={label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-3 w-[18px] rounded-sm ${swatch}`} />
            {label}
          </li>
        ))}
        <li>Small numbers are paydays, bold when a month has an extra one</li>
      </ul>

      <BillHistorySheet
        bill={bills.find(b => b.id === historyBill?.id) ?? null}
        payments={payments}
        open={historyBill !== null} onClose={() => setHistoryBill(null)} />
    </Layout>
  );
}
