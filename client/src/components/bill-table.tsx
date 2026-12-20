import { type ReactNode } from "react";
import { clsx } from "clsx";
import { format, isSameMonth } from "date-fns";
import { Archive, ArrowDown, ArrowUp, ArrowUpDown, Check, Pencil, Undo2 } from "lucide-react";
import { type Bill } from "@shared/schema";
import { isEveryMonth } from "@shared/date-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
import { isDueSoon, formatRelativeDue } from "@/lib/bill-status";
import { canPayAhead } from "@/lib/month-budget";
import { formatCurrency } from "@/lib/utils";

export type SortConfig = {
  key: string;
  direction: "asc" | "desc";
} | null;

export type BillStatusItem = {
  bill: Bill;
  status: "paid" | "pending" | "overdue";
  dueDate: Date;
  amount: string;
  paymentId: number | undefined;
  nextCycle?: { dueDate: Date; amount: string; paymentId: number };
  paidAhead?: { dueDate: Date; paymentId: number }[];
  /** Future-month preview row with no payment record yet. */
  projected?: boolean;
};

const SORT_OPTIONS: { key: string; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "category", label: "Category" },
  { key: "date", label: "Due date" },
  { key: "amount", label: "Amount" },
  { key: "status", label: "Status" },
];

// Icon buttons are 32px with a mouse, 44px on touch screens.
const ICON_BUTTON = "h-8 w-8 coarse:h-11 coarse:w-11 text-muted-foreground no-default-hover-elevate";
const PRIMARY_BUTTON = "bg-primary text-primary-foreground hover-elevate shadow-sm h-9 coarse:h-11 rounded-lg text-xs coarse:text-sm font-semibold px-3 coarse:px-5";

function SortIcon({ column, sortConfig }: { column: string; sortConfig: SortConfig }) {
  if (sortConfig?.key !== column) return <ArrowUpDown className="ml-2 h-4 w-4 opacity-50" aria-hidden="true" />;
  return sortConfig.direction === "asc"
    ? <ArrowUp className="ml-2 h-4 w-4" aria-hidden="true" />
    : <ArrowDown className="ml-2 h-4 w-4" aria-hidden="true" />;
}

/** Paid is a state of the current cycle; urgency only applies to what is still unpaid. */
function getStatusDisplay(item: BillStatusItem): { label: string; className: string } {
  if (item.status === "overdue") {
    return { label: "Overdue", className: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30" };
  }
  if (item.status === "paid") {
    return { label: "Paid", className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30" };
  }
  return isDueSoon(item.bill, item.dueDate, new Date())
    ? { label: "Due soon", className: "bg-amber-500/10 text-amber-800 dark:text-amber-400 border-amber-500/30" }
    : { label: "Upcoming", className: "text-muted-foreground bg-background border-border" };
}

function getPaidNote(item: BillStatusItem): string | null {
  if (item.status !== "paid" || !item.nextCycle) return null;
  const periodFormat = item.bill.frequency === "yearly" ? "yyyy" : isEveryMonth(item.bill) ? "MMM" : "MMM yyyy";
  const latestPaidAhead = item.paidAhead?.[item.paidAhead.length - 1];
  return latestPaidAhead
    ? `Paid through ${format(latestPaidAhead.dueDate, periodFormat)}`
    : `${format(item.dueDate, periodFormat)} paid`;
}

function DueInfo({ item, readOnly }: { item: BillStatusItem; readOnly: boolean }) {
  // Once the current cycle is paid, the row's date and amount are the next payment's.
  const displayDueDate = item.nextCycle?.dueDate ?? item.dueDate;
  const now = new Date();
  const soon = item.status !== "overdue" && isDueSoon(item.bill, displayDueDate, now);
  return (
    <>
      <div className="whitespace-nowrap">{format(displayDueDate, isEveryMonth(item.bill) ? "MMM d" : "MMM d, yyyy")}</div>
      <div
        className={clsx(
          "text-xs",
          item.status === "overdue" ? "text-rose-700 dark:text-rose-400" : soon ? "text-amber-800 dark:text-amber-400" : "text-muted-foreground"
        )}
      >
        {item.nextCycle ? "Next · " : ""}{formatRelativeDue(displayDueDate, now)}
      </div>
      {!readOnly && isEveryMonth(item.bill) && !isSameMonth(displayDueDate, now) && (
        <div className="text-xs text-muted-foreground">Counts toward {format(displayDueDate, "MMMM")}'s budget</div>
      )}
    </>
  );
}

function StatusInfo({ item }: { item: BillStatusItem }) {
  const status = getStatusDisplay(item);
  const paidNote = getPaidNote(item);
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge className={clsx("font-semibold", status.className)} variant="outline">
        {status.label}
      </Badge>
      {paidNote && (
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Check className="h-3 w-3" aria-hidden="true" /> {paidNote}
        </span>
      )}
    </div>
  );
}

interface RowActionsProps {
  item: BillStatusItem;
  readOnly: boolean;
  monthsAhead: number;
  onDeleteBill: (id: number) => void;
  onMarkPaid: (bill: Bill, dueDate: Date, paymentId?: number) => void;
  onRevertPayment: (paymentId: number) => void;
  revertPending: boolean;
}

/**
 * The primary action (Mark Paid / Pay Ahead) is always visible. Edit, archive
 * and undo are secondary: tucked away until hover or keyboard focus on a
 * mouse device, always shown on touch screens where hover doesn't exist.
 */
function RowActions({ item, readOnly, monthsAhead, onDeleteBill, onMarkPaid, onRevertPayment, revertPending }: RowActionsProps) {
  const { bill } = item;
  // Undo peels back the most recent payment: one paid ahead if any, else the current cycle's.
  const latestPaidAhead = item.paidAhead?.[item.paidAhead.length - 1];

  let primary: { label: string; dueDate: Date; paymentId?: number } | null = null;
  if (!readOnly && item.status !== "paid") {
    primary = { label: "Mark Paid", dueDate: item.dueDate, paymentId: item.paymentId };
  } else if (readOnly && canPayAhead(item, monthsAhead)) {
    primary = {
      label: isDueSoon(bill, item.dueDate, new Date()) ? "Mark Paid" : "Pay Ahead",
      dueDate: item.dueDate,
      paymentId: item.paymentId,
    };
  } else if (item.status === "paid" && item.nextCycle) {
    primary = {
      label: isDueSoon(bill, item.nextCycle.dueDate, new Date()) ? "Mark Paid" : "Pay Ahead",
      dueDate: item.nextCycle.dueDate,
      paymentId: item.nextCycle.paymentId,
    };
  }

  return (
    <div className="flex items-center justify-end gap-2">
      <div className="flex items-center gap-1 transition-opacity fine-hover:opacity-0 fine-hover:group-hover:opacity-100 fine-hover:focus-within:opacity-100">
        {!readOnly && item.status === "paid" && item.paymentId && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onRevertPayment(latestPaidAhead?.paymentId ?? item.paymentId!)}
            disabled={revertPending}
            className={clsx(ICON_BUTTON, "hover:text-foreground")}
            aria-label={latestPaidAhead ? `Undo ${format(latestPaidAhead.dueDate, "MMM d")} payment for ${bill.name}` : `Revert ${bill.name} to pending`}
            title={latestPaidAhead ? `Undo ${format(latestPaidAhead.dueDate, "MMM d")} payment` : "Revert to Pending"}
          >
            <Undo2 className="h-4 w-4" />
          </Button>
        )}

        <EditBillDialog
          bill={bill}
          currentPaidPayment={
            item.status === "paid" && item.paymentId != null
              ? { id: item.paymentId, amount: item.amount, dueDate: item.dueDate }
              : null
          }
          trigger={
            <Button variant="ghost" size="icon" aria-label={`Edit ${bill.name}`} title="Edit bill" className={clsx(ICON_BUTTON, "hover:text-foreground")}>
              <Pencil className="h-4 w-4" />
            </Button>
          }
        />

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`Archive ${bill.name}`} title="Archive bill" className={clsx(ICON_BUTTON, "hover:text-destructive")}>
              <Archive className="h-4 w-4" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="bg-card border-border">
            <AlertDialogHeader>
              <AlertDialogTitle>Archive Bill</AlertDialogTitle>
              <AlertDialogDescription>
                Archive "{bill.name}"? It'll be hidden from your dashboard and stop generating new payments, but its payment history stays intact and stays visible in History.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="bg-background border-border">Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => onDeleteBill(bill.id)}
              >
                Archive
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {primary && (
        <Button
          size="sm"
          onClick={() => onMarkPaid(bill, primary!.dueDate, primary!.paymentId)}
          aria-label={`${primary.label}: ${bill.name}`}
          className={PRIMARY_BUTTON}
        >
          {primary.label}
        </Button>
      )}
    </div>
  );
}

interface BillTableProps {
  items: BillStatusItem[];
  title: string;
  sortConfig: SortConfig;
  onSort: (key: string) => void;
  onSortChange: (config: SortConfig) => void;
  onShowHistory: (bill: Bill) => void;
  onDeleteBill: (id: number) => void;
  onMarkPaid: (bill: Bill, dueDate: Date, paymentId?: number) => void;
  onRevertPayment: (paymentId: number) => void;
  revertPending: boolean;
  /** Rendered beside the title, e.g. month navigation. */
  headerExtra?: ReactNode;
  /** Future-month preview: no payment actions, no "counts toward" hints. */
  readOnly?: boolean;
  /** Months past the current one this table is showing (0 = current month). */
  monthsAhead?: number;
  emptyMessage?: string;
}

// Module scope (not inside Dashboard) so it keeps a stable component identity
// across Dashboard re-renders — otherwise every search keystroke would remount
// the whole table subtree instead of diffing it.
//
// Below `md` each bill is a card (the table's 6 columns can't fit a phone, and
// the actions column used to scroll off-screen). From `md` up it's a table.
export function BillTable({
  items,
  title,
  sortConfig,
  onSort,
  onSortChange,
  onShowHistory,
  onDeleteBill,
  onMarkPaid,
  onRevertPayment,
  revertPending,
  headerExtra,
  readOnly = false,
  monthsAhead = 0,
  emptyMessage = "No bills found",
}: BillTableProps) {
  const actionProps = { readOnly, monthsAhead, onDeleteBill, onMarkPaid, onRevertPayment, revertPending };
  const sortId = `sort-${title.replace(/\W+/g, "-").toLowerCase()}`;

  const sortableHead = (key: string, label: string, className?: string) => (
    <TableHead
      className={className}
      aria-sort={sortConfig?.key === key ? (sortConfig.direction === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(key)}
        className="flex items-center hover:text-foreground transition-colors w-full"
      >
        {label} <SortIcon column={key} sortConfig={sortConfig} />
      </button>
    </TableHead>
  );

  return (
    <div className="bg-card text-card-foreground rounded-2xl border border-border shadow-sm overflow-hidden mb-8 transition-colors">
      <div className="px-4 md:px-6 py-3 md:py-4 border-b border-border flex flex-wrap justify-between items-center gap-2 bg-muted/30">
        <h2 className="text-lg font-display font-bold">{title}</h2>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 md:hidden">
            <label htmlFor={sortId} className="sr-only">Sort {title}</label>
            <select
              id={sortId}
              value={sortConfig?.key ?? ""}
              onChange={(e) => onSortChange(e.target.value ? { key: e.target.value, direction: sortConfig?.direction ?? "asc" } : null)}
              className="h-11 px-2 rounded-lg text-sm border border-input bg-card text-foreground"
            >
              <option value="">Sort: default</option>
              {SORT_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>Sort: {o.label}</option>
              ))}
            </select>
            {sortConfig && (
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11"
                aria-label={sortConfig.direction === "asc" ? "Sorted ascending, switch to descending" : "Sorted descending, switch to ascending"}
                onClick={() => onSortChange({ ...sortConfig, direction: sortConfig.direction === "asc" ? "desc" : "asc" })}
              >
                {sortConfig.direction === "asc" ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
              </Button>
            )}
          </div>
          {headerExtra}
        </div>
      </div>

      {items.length === 0 && (
        <p className="h-24 flex items-center justify-center text-muted-foreground text-sm">{emptyMessage}</p>
      )}

      {/* Phone layout: one card per bill, primary action always in reach */}
      {items.length > 0 && (
        <ul className="md:hidden divide-y divide-border/60">
          {items.map((item) => (
            <li key={item.bill.id} className="group p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <button
                    onClick={() => onShowHistory(item.bill)}
                    className="flex flex-wrap items-center gap-x-2 text-left font-medium text-foreground coarse:min-h-11"
                  >
                    <span>{item.bill.name}</span>
                    {item.bill.isAutoPay && (
                      <Badge variant="outline" className="h-5 text-xs bg-primary/5 text-primary border-primary/20">Auto</Badge>
                    )}
                  </button>
                  <div className="text-xs text-muted-foreground mt-0.5">{item.bill.category}</div>
                </div>
                <div className="font-display font-bold text-foreground tabular-nums shrink-0">
                  {formatCurrency(Number(item.nextCycle?.amount ?? item.amount))}
                </div>
              </div>
              <div className="flex items-start justify-between gap-3 text-sm">
                <div className="text-foreground/80"><DueInfo item={item} readOnly={readOnly} /></div>
                <StatusInfo item={item} />
              </div>
              <RowActions item={item} {...actionProps} />
            </li>
          ))}
        </ul>
      )}

      {/* Tablet and desktop layout */}
      {items.length > 0 && (
        <div className="hidden md:block">
          <Table>
            <caption className="sr-only">{title}</caption>
            <TableHeader>
              <TableRow>
                {sortableHead("name", "Bill Name", "pl-6")}
                {sortableHead("category", "Category", "hidden 2xl:table-cell")}
                {sortableHead("date", "Due Date")}
                {sortableHead("amount", "Amount")}
                {sortableHead("status", "Status")}
                <TableHead className="text-right pr-6">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.bill.id} className="group hover:bg-muted/20 transition-colors border-border/50">
                  <TableCell className="pl-6 font-medium text-foreground">
                    <button
                      onClick={() => onShowHistory(item.bill)}
                      className="flex items-center gap-2 hover:text-primary transition-colors text-left group/name"
                    >
                      <span className="group-hover/name:underline underline-offset-2">{item.bill.name}</span>
                      {item.bill.isAutoPay && (
                        <Badge variant="outline" className="h-5 text-xs bg-primary/5 text-primary border-primary/20">Auto</Badge>
                      )}
                    </button>
                    <div className="2xl:hidden text-xs font-normal text-muted-foreground">{item.bill.category}</div>
                  </TableCell>
                  <TableCell className="hidden 2xl:table-cell">
                    <Badge variant="outline" className="font-normal text-muted-foreground bg-background border-border">
                      {item.bill.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-foreground/80">
                    <DueInfo item={item} readOnly={readOnly} />
                  </TableCell>
                  <TableCell className="font-display font-bold text-foreground tabular-nums">
                    {formatCurrency(Number(item.nextCycle?.amount ?? item.amount))}
                  </TableCell>
                  <TableCell>
                    <StatusInfo item={item} />
                  </TableCell>
                  <TableCell className="text-right pr-6">
                    <RowActions item={item} {...actionProps} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
