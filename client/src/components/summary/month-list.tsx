import { differenceInCalendarDays, format } from "date-fns";
import { CaretRight, Check, Money } from "@phosphor-icons/react";
import { clsx } from "clsx";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { getCategoryIcon } from "@/lib/category-icons";
import { sumAmounts } from "@/lib/money";
import { formatCurrency } from "@/lib/utils";
import type { ComingUpItem, MonthRow } from "@/lib/year-model";

interface RowActions {
  today: Date;
  onPay: (row: MonthRow, opener: HTMLElement) => void;
  onOpen: (row: MonthRow) => void;
}

function When({ row, today }: { row: MonthRow; today: Date }) {
  const auto = row.bill.isAutoPay ? " · auto" : "";
  if (row.state === "paid") return <>paid {format(row.paidDate ?? row.dueDate, "MMM d")}{auto}</>;

  const days = differenceInCalendarDays(row.dueDate, today);
  if (row.state === "overdue") {
    return <span className="font-semibold text-due">Overdue · {format(row.dueDate, "MMM d")}</span>;
  }
  const relative = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
  return <>{format(row.dueDate, "MMM d")}{days >= 0 && days <= 14 ? ` · ${relative}` : ""}{auto}</>;
}

/** Two lines on a phone, one from 520px up. */
function BillRow({ row, primary, today, onPay, onOpen }: RowActions & { row: MonthRow; primary?: boolean }) {
  const CategoryIcon = getCategoryIcon(row.bill.category);
  const paid = row.state === "paid";

  return (
    <li className="grid min-h-10 grid-cols-[18px_minmax(0,1fr)_auto_56px] items-center gap-x-2 border-b border-border py-1 text-[13px] last:border-b-0 min-[520px]:grid-cols-[18px_minmax(0,1fr)_140px_96px_56px]">
      <CategoryIcon className="row-span-2 h-[18px] w-[18px] text-muted-foreground min-[520px]:row-span-1" aria-hidden="true" />
      <button type="button" onClick={() => onOpen(row)} className="truncate text-left font-medium hover:underline coarse:min-h-8">
        {row.bill.name}
      </button>
      <span className="col-start-2 row-start-2 truncate text-xs text-muted-foreground min-[520px]:col-start-3 min-[520px]:row-start-1">
        <When row={row} today={today} />
      </span>
      <span
        className={clsx(
          "col-start-3 row-span-2 row-start-1 text-right font-mono tabular-nums min-[520px]:col-start-4 min-[520px]:row-span-1",
          paid ? "text-muted-foreground" : "font-semibold",
        )}
      >
        {formatCurrency(row.amount)}
      </span>
      <span className="col-start-4 row-span-2 row-start-1 justify-self-end min-[520px]:col-start-5 min-[520px]:row-span-1">
        {paid ? (
          <Check className="mr-2.5 h-4 w-4 text-muted-foreground" aria-label="Paid" />
        ) : row.payable ? (
          <Button
            size="sm"
            variant={primary ? "default" : "outline"}
            className="min-h-7 h-7 px-2.5 coarse:h-11"
            onClick={event => onPay(row, event.currentTarget)}
            aria-label={`Pay ${row.bill.name}`}
          >
            Pay
          </Button>
        ) : null}
      </span>
    </li>
  );
}

function Heading({ title, total }: { title: React.ReactNode; total: string }) {
  return (
    <>
      <span className="flex items-center gap-1">{title}</span>
      <span className="font-mono tabular-nums">{total}</span>
    </>
  );
}

const HEADING = "flex w-full justify-between gap-2 border-b border-border pb-1 text-xs font-bold text-muted-foreground";

export function ComingUp({ items, ...actions }: RowActions & { items: ComingUpItem[] }) {
  const bills = items.flatMap(item => (item.kind === "bill" ? [item.row] : []));
  if (!bills.length) return null;
  const firstPayable = bills.find(row => row.payable);

  return (
    <section className="mt-4">
      <h2 className={HEADING}>
        <Heading title="Coming up" total={formatCurrency(sumAmounts(bills.map(r => r.amount)))} />
      </h2>
      <ul>
        {items.map(item =>
          item.kind === "payday" ? (
            <li key={`payday-${item.date.getTime()}`} className="flex items-center gap-2 pb-0.5 pt-1.5 text-[11px] font-bold text-mark">
              <Money className="h-4 w-4" aria-hidden="true" />
              Payday {format(item.date, "EEE, MMM d")}
              <span className="flex-1 border-t border-dashed border-sel" />
            </li>
          ) : (
            <BillRow key={item.row.key} row={item.row} primary={item.row === firstPayable} {...actions} />
          ),
        )}
      </ul>
    </section>
  );
}

export function PaidList({ rows, defaultOpen, ...actions }: RowActions & { rows: MonthRow[]; defaultOpen: boolean }) {
  if (!rows.length) return null;

  return (
    <Collapsible defaultOpen={defaultOpen} className="mt-4">
      <CollapsibleTrigger className={clsx(HEADING, "coarse:min-h-11 coarse:items-end [&[data-state=open]_svg]:rotate-90")}>
        <Heading
          title={<>{rows.length} paid <CaretRight className="h-3 w-3" aria-hidden="true" /></>}
          total={formatCurrency(sumAmounts(rows.map(r => r.amount)))}
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul>
          {rows.map(row => <BillRow key={row.key} row={row} {...actions} />)}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
