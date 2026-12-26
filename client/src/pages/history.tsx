import { useState } from "react";
import { format, startOfDay } from "date-fns";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, DownloadSimple } from "@phosphor-icons/react";
import type { Bill, Payment } from "@shared/schema";
import { BillHistorySheet } from "@/components/bill-history-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBills } from "@/hooks/use-bills";
import { usePayments } from "@/hooks/use-payments";
import { parseCalendarDate } from "@/lib/calendar-date";
import { getCategoryIcon } from "@/lib/category-icons";
import {
  DEFAULT_SORT,
  groupByMonth,
  historyRows,
  type HistoryRow,
  type HistoryState,
  type HistoryView,
  type Sort,
  type SortKey,
} from "@/lib/history-model";
import { sumAmounts } from "@/lib/money";
import { STATUS_BADGE } from "@/lib/status-style";
import { cn, formatCurrency } from "@/lib/utils";

const STATE: Record<HistoryState, { label: string; badge: string }> = {
  paid: { label: "Paid", badge: STATUS_BADGE.paid },
  overdue: { label: "Overdue", badge: STATUS_BADGE.overdue },
  dueSoon: { label: "Due soon", badge: STATUS_BADGE.pending },
  pending: { label: "Pending", badge: STATUS_BADGE.upcoming },
};

type Column = { label: string; key?: SortKey; className?: string; wideOnly?: boolean };

// A column that drops out on phones shrinks to nothing rather than leaving the
// table, so the month rows' colSpan stays right.
const NARROW_HIDDEN = "w-0 overflow-hidden px-0 min-[640px]:px-3";

const COLUMNS: Record<HistoryView, Column[]> = {
  paid: [
    { label: "Bill", key: "name" },
    { label: "Due", key: "due", wideOnly: true, className: "min-[640px]:w-36" },
    { label: "Paid", key: "paid", className: "w-20 min-[640px]:w-40" },
    { label: "Amount", key: "amount", className: "w-24 text-right min-[640px]:w-32" },
  ],
  upcoming: [
    { label: "Bill", key: "name" },
    { label: "Due", key: "due", className: "w-20 min-[640px]:w-40" },
    { label: "Status", wideOnly: true, className: "min-[640px]:w-36" },
    { label: "Amount", key: "amount", className: "w-24 text-right min-[640px]:w-32" },
  ],
};

function Day({ date }: { date: Date }) {
  return (
    <>
      <span className="min-[640px]:hidden">{format(date, "M/d/yy")}</span>
      <span className="hidden min-[640px]:inline">{format(date, "MMM d, yyyy")}</span>
    </>
  );
}

function exportToCSV(payments: Payment[], billMap: Map<number, Bill>) {
  const header = ["Bill Name", "Category", "Due Date", "Paid Date", "Amount", "Status"];
  const rows = [...payments]
    .sort((a, b) => new Date(b.paidDate ?? 0).getTime() - new Date(a.paidDate ?? 0).getTime())
    .map((p) => {
      const bill = billMap.get(p.billId);
      return [
        bill?.name ?? "Unknown",
        bill?.category ?? "Uncategorized",
        format(parseCalendarDate(p.dueDate), "yyyy-MM-dd"),
        p.paidDate ? format(parseCalendarDate(p.paidDate), "yyyy-MM-dd") : "",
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

function Row({ row, view, onOpen }: { row: HistoryRow; view: HistoryView; onOpen: (bill: Bill) => void }) {
  const { bill, payment, state } = row;
  const Icon = getCategoryIcon(bill?.category ?? "Other");
  const cell = "border-t border-border px-3 py-2";

  return (
    <tr className="hover:bg-muted/50">
      <td className={cell}>
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {bill ? (
            <button type="button" onClick={() => onOpen(bill)} title={bill.category} className="min-w-0 truncate text-left font-medium underline-offset-2 hover:underline coarse:min-h-11">
              {bill.name}
            </button>
          ) : <span className="truncate">{row.name}</span>}
          {bill?.endedAt ? (
            <Badge variant="outline" className="hidden whitespace-nowrap border-paid/30 text-xs font-normal text-paid min-[640px]:inline-flex">
              Ended {format(parseCalendarDate(bill.endedAt), "MMM yyyy")}
            </Badge>
          ) : bill?.archived && (
            <Badge variant="outline" className="hidden text-xs font-normal text-muted-foreground min-[640px]:inline-flex">
              Archived
            </Badge>
          )}
        </div>
      </td>
      {view === "paid" ? (
        <>
          <td className={cn(cell, NARROW_HIDDEN, "text-muted-foreground")}>
            <span className="hidden min-[640px]:inline"><Day date={row.due} /></span>
          </td>
          <td className={clsx(cell, "text-muted-foreground")}>
            {row.paid ? <Day date={row.paid} /> : "—"}
            {payment.confirmationNumber && (
              <span className="block truncate text-xs" title={payment.confirmationNumber}>Conf# {payment.confirmationNumber}</span>
            )}
          </td>
        </>
      ) : (
        <>
          <td className={clsx(cell, state === "overdue" ? "font-semibold text-due" : "text-muted-foreground")}><Day date={row.due} /></td>
          <td className={cn(cell, NARROW_HIDDEN)}>
            <Badge variant="outline" className={clsx("hidden text-xs font-semibold min-[640px]:inline-flex", STATE[state].badge)}>{STATE[state].label}</Badge>
          </td>
        </>
      )}
      <td className={clsx(cell, "text-right font-mono font-semibold tabular-nums")}>{formatCurrency(Number(payment.amount))}</td>
    </tr>
  );
}

export default function History() {
  const paymentsQuery = usePayments();
  const billsQuery = useBills();
  const [openBillId, setOpenBillId] = useState<number | null>(null);
  const [view, setView] = useState<HistoryView>("paid");
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT.paid);

  const payments = paymentsQuery.data;
  const bills = billsQuery.data;

  if (paymentsQuery.isError || billsQuery.isError) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-center">
        <p className="mb-3 font-medium">Your history didn't load.</p>
        <Button onClick={() => { billsQuery.refetch(); paymentsQuery.refetch(); }}>Try again</Button>
      </div>
    );
  }

  if (!payments || !bills) {
    return (
      <>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96 rounded-xl" />
      </>
    );
  }

  const today = startOfDay(new Date());
  const billMap = new Map(bills.map(b => [b.id, b]));
  const paidPayments = payments.filter(p => p.status === "paid");
  const paidThisYear = sumAmounts(
    paidPayments.filter(p => p.paidDate && parseCalendarDate(p.paidDate).getFullYear() === today.getFullYear()).map(p => p.amount),
  );

  const rows = historyRows(payments, bills, view, sort, today);
  const paidCount = historyRows(payments, bills, "paid", DEFAULT_SORT.paid, today).length;
  const upcoming = historyRows(payments, bills, "upcoming", DEFAULT_SORT.upcoming, today);
  const overdue = upcoming.filter(r => r.state === "overdue").length;
  const groups = sort.key === "due" || sort.key === "paid"
    ? groupByMonth(rows, sort.key)
    : [{ month: "all", label: "", total: 0, rows }];

  const changeView = (next: HistoryView) => {
    setView(next);
    setSort(DEFAULT_SORT[next]);
  };

  const sortBy = (key: SortKey) => setSort(current => current.key === key
    ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
    // Names start at A, amounts at the biggest, dates the way the view reads.
    : { key, dir: key === "name" ? "asc" : key === "amount" ? "desc" : DEFAULT_SORT[view].dir });

  const toggle = (value: HistoryView, label: string, count: number, note?: string) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => changeView(value)}
      className={clsx(
        "rounded-md px-3 py-1 text-[13px] font-semibold coarse:min-h-11",
        view === value ? "bg-now text-mark ring-[1.5px] ring-inset ring-sel" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label} <span className="font-mono text-xs">{count}</span>
      {note && <span className="ml-1.5 text-xs text-due">{note}</span>}
    </button>
  );

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 tabIndex={-1} className="outline-none text-[21px] font-bold leading-tight min-[520px]:text-2xl">History</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            <b className="text-foreground">{formatCurrency(paidThisYear)}</b> paid in {today.getFullYear()}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Show" className="flex gap-1 rounded-lg border border-border bg-card p-1">
            {toggle("paid", "Paid", paidCount)}
            {toggle("upcoming", "Upcoming", upcoming.length, overdue ? `${overdue} overdue` : undefined)}
          </div>
          {paidPayments.length > 0 && (
            <Button variant="outline" size="sm" className="gap-1.5 coarse:h-11" onClick={() => exportToCSV(paidPayments, billMap)} data-testid="button-export-csv">
              <DownloadSimple className="h-4 w-4" />
              Export CSV
            </Button>
          )}
        </div>
      </div>

      <div className="!mt-3 overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full table-fixed border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {COLUMNS[view].map(({ label, key, className, wideOnly }) => {
                const active = key !== undefined && sort.key === key;
                const Arrow = sort.dir === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={label}
                    scope="col"
                    aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={cn("px-3 py-2 text-left text-xs font-semibold text-muted-foreground", wideOnly && NARROW_HIDDEN, className)}
                  >
                    {key ? (
                      <button type="button" onClick={() => sortBy(key)} className={cn("inline-flex items-center gap-1 hover:text-foreground coarse:min-h-11", active && "text-foreground", wideOnly && "hidden min-[640px]:inline-flex")}>
                        {label}
                        {active && <Arrow className="h-3 w-3" aria-hidden="true" />}
                      </button>
                    ) : <span className={wideOnly ? "hidden min-[640px]:inline" : undefined}>{label}</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={COLUMNS[view].length} className="border-t border-border py-12 text-center text-muted-foreground">
                  {view === "paid" ? "Nothing paid yet." : "Nothing waiting to be paid."}
                </td>
              </tr>
            )}
            {rows.length > 0 && groups.flatMap(group => [
              group.label && (
                <tr key={group.month} className="bg-muted/40">
                  <th scope="rowgroup" colSpan={COLUMNS[view].length} className="border-t border-border px-3 py-1.5 text-xs font-bold">
                    <span className="flex justify-between gap-3">
                      <span>{group.label}</span>
                      <span className="font-mono tabular-nums">{formatCurrency(group.total)}</span>
                    </span>
                  </th>
                </tr>
              ),
              ...group.rows.map(row => <Row key={row.payment.id} row={row} view={view} onOpen={b => setOpenBillId(b.id)} />),
            ])}
          </tbody>
        </table>
      </div>

      <BillHistorySheet
        bill={bills.find(b => b.id === openBillId) ?? null}
        payments={payments}
        open={openBillId !== null}
        onClose={() => setOpenBillId(null)}
      />
    </>
  );
}
