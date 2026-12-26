import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { format, parseISO, startOfDay } from "date-fns";
import { clsx } from "clsx";
import type { Bill } from "@shared/schema";
import { BillHistorySheet } from "@/components/bill-history-sheet";
import { useCreateBillStore } from "@/components/create-bill-dialog";
import { Layout } from "@/components/layout";
import { useMarkPaidDialog } from "@/components/mark-paid-dialog";
import { PayScheduleSheet } from "@/components/pay-schedule-sheet";
import { ComingUp, PaidList } from "@/components/summary/month-list";
import { MonthStrip } from "@/components/summary/month-strip";
import { YearlyAhead } from "@/components/summary/yearly-ahead";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBills } from "@/hooks/use-bills";
import { usePaySchedule } from "@/hooks/use-pay-schedule";
import { usePayments } from "@/hooks/use-payments";
import { paydaysFor, scheduleStatus } from "@/lib/pay-schedule";
import { formatCurrency } from "@/lib/utils";
import {
  buildRows,
  comingUp,
  monthHeadline,
  monthSummary,
  setAsidePerMonth,
  windowMonths,
  withPaydays,
  yearlyAhead,
  type MonthRow,
  type MonthSummary,
} from "@/lib/year-model";

function subline({ paid, unpaid, carried, yearly, variableDelta }: MonthSummary): string[] {
  return [
    carried ? `includes ${formatCurrency(carried)} overdue from earlier` : "",
    paid && unpaid ? `${formatCurrency(paid)} paid` : "",
    yearly ? `${formatCurrency(yearly)} is yearly bills` : "",
    variableDelta ? `variable bills ${formatCurrency(Math.abs(variableDelta))} ${variableDelta > 0 ? "over" : "under"}` : "",
  ].filter(Boolean);
}

export default function Summary() {
  const billsQuery = useBills();
  const paymentsQuery = usePayments();
  const scheduleQuery = usePaySchedule();
  const schedule = scheduleQuery.data;
  const openPay = useMarkPaidDialog(s => s.openDialog);
  const openAddBill = useCreateBillStore(s => s.openDialog);
  const [, navigate] = useLocation();
  const search = useSearch();
  const [historyBill, setHistoryBill] = useState<Bill | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const bills = billsQuery.data;
  const payments = paymentsQuery.data;
  const todayTime = startOfDay(new Date()).getTime();
  const today = useMemo(() => new Date(todayTime), [todayTime]);
  const rows = useMemo(() => buildRows(bills ?? [], payments ?? [], today), [bills, payments, today]);

  const months = windowMonths(today);
  const current = format(today, "yyyy-MM");
  const requested = new URLSearchParams(search).get("month");
  const selected = requested && months.includes(requested) ? requested : current;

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
        <Skeleton className="h-20 rounded-xl" />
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

  const monthDate = parseISO(`${selected}-01`);
  const summary = monthSummary(rows, selected, today);
  const upcoming = comingUp(rows, selected, today);
  const paydays = paydaysFor(schedule, selected);
  const parts = subline(summary);
  const payStatus = scheduleStatus(schedule, scheduleQuery.isError);
  const payLabel = payStatus === "loading" ? "Loading paydays"
    : payStatus === "failed" ? "Pay schedule didn't load. Try again"
    : paydays.length ? `paydays ${format(monthDate, "MMM")} ${paydays.map(d => d.getDate()).join(", ")}`
    : payStatus === "set" ? "Edit pay schedule" : "Add pay schedule";

  // Markers for every month the list reaches into, but none trailing past the selected one.
  const listMonths = Array.from(new Set([selected, ...upcoming.map(r => r.month)]));
  const lastDue = upcoming.length ? upcoming[upcoming.length - 1].dueDate : monthDate;
  const markers = listMonths
    .flatMap(month => paydaysFor(schedule, month))
    .filter(day => format(day, "yyyy-MM") === selected || day <= lastDue);
  const items = withPaydays(upcoming, markers, selected === current ? today : monthDate);

  const yearly = yearlyAhead(bills, payments, today);
  const actions = {
    today,
    onPay: (row: MonthRow, opener: HTMLElement) => openPay(row.bill, row.dueDate, row.paymentId, opener),
    onOpen: (row: MonthRow) => setHistoryBill(row.bill),
  };

  return (
    <Layout>
      <MonthStrip
        months={months.map(month => ({ month, total: monthSummary(rows, month, today).total }))}
        current={current}
        selected={selected}
        onSelect={month => navigate(month === current ? "/" : `/?month=${month}`, { replace: true })}
      />

      <div className={clsx("!mt-3 grid items-start gap-3", yearly.length > 0 && "min-[860px]:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]")}>
        <div className="rounded-xl border border-border bg-card p-3 min-[520px]:p-4">
          {/* Only the headline is announced; a live card would read the whole list on every change. */}
          <div aria-live="polite" aria-atomic="true">
            <h1 tabIndex={-1} className="outline-none text-[21px] font-bold leading-tight min-[520px]:text-2xl">{monthHeadline(summary, format(monthDate, "MMMM"))}</h1>
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {parts.map(part => <span key={part}>{part} · </span>)}
            <button
              type="button"
              disabled={payStatus === "loading"}
              onClick={() => (payStatus === "failed" ? scheduleQuery.refetch() : setScheduleOpen(true))}
              className="relative font-semibold text-foreground underline-offset-2 hover:underline coarse:after:absolute coarse:after:-inset-3 coarse:after:content-['']"
            >
              {payLabel}
            </button>
          </p>
          <ComingUp items={items} {...actions} />
          <PaidList
            key={selected}
            rows={summary.rows.filter(r => r.state === "paid")}
            defaultOpen={upcoming.length === 0}
            {...actions}
          />
        </div>
        {yearly.length > 0 && <YearlyAhead bills={yearly} setAside={setAsidePerMonth(bills)} onOpen={setHistoryBill} />}
      </div>

      <BillHistorySheet
        bill={bills.find(b => b.id === historyBill?.id) ?? null}
        payments={payments}
        open={historyBill !== null} onClose={() => setHistoryBill(null)} />
      <PayScheduleSheet open={scheduleOpen} onOpenChange={setScheduleOpen} />
    </Layout>
  );
}
