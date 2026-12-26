import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { format, parseISO } from "date-fns";
import { clsx } from "clsx";
import { isEveryMonth } from "@shared/date-utils";
import type { Bill, PaySchedule } from "@shared/schema";
import { getCategoryIcon } from "@/lib/category-icons";
import { sumAmounts } from "@/lib/money";
import { paydaysFor } from "@/lib/pay-schedule";
import { formatCurrency } from "@/lib/utils";
import type { MonthRow, RowState } from "@/lib/year-model";

interface YearGridProps {
  months: string[];
  current: string;
  rows: MonthRow[];
  schedule: PaySchedule | null | undefined;
  onPay: (row: MonthRow, opener: HTMLElement) => void;
  onOpen: (bill: Bill) => void;
}

const STATE_WORDS: Record<RowState, string> = {
  paid: "paid",
  overdue: "overdue",
  dueSoon: "due soon",
  toPay: "to pay",
  expected: "expected",
};

const CELL_STYLE: Record<RowState, string> = {
  paid: "",
  overdue: "border-[1.5px] border-due font-bold text-due",
  dueSoon: "bg-primary font-bold text-primary-foreground",
  toPay: "border-[1.5px] border-sel font-bold",
  expected: "border border-dashed border-muted-foreground text-muted-foreground",
};

const figure = (n: number, decimals = n % 1 ? 2 : 0) =>
  n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

const sum = (rows: MonthRow[]) => sumAmounts(rows.map(r => r.amount));

type CellProps = { items: MonthRow[]; max: number; tabbable: boolean; onActive: () => void } & Pick<YearGridProps, "onPay" | "onOpen">;

function Cell({ items, max, tabbable, onActive, onPay, onOpen }: CellProps) {
  if (!items.length) return null;
  const total = sum(items);
  const unpaid = items.filter(r => r.state !== "paid");
  // Rows arrive in date order, so the first unpaid one is the most pressing.
  const lead = unpaid[0] ?? items[0];
  const payable = unpaid.find(r => r.payable);
  const describe = (r: MonthRow) => `${format(r.dueDate, "MMM d")}, ${formatCurrency(r.amount)}, ${STATE_WORDS[r.state]}`;
  const detail = items.map(describe).join("; ");

  return (
    <button
      type="button"
      data-cell
      tabIndex={tabbable ? 0 : -1}
      onFocus={onActive}
      title={detail}
      aria-label={`${payable ? "Pay " : ""}${lead.bill.name}: ${detail}`}
      onClick={event => (payable ? onPay(payable, event.currentTarget) : onOpen(lead.bill))}
      className={clsx(
        "flex h-6 w-full items-center justify-end whitespace-nowrap rounded px-1.5 font-mono text-xs tabular-nums hover:outline hover:outline-2 hover:outline-ring coarse:h-11",
        CELL_STYLE[lead.state],
      )}
      style={lead.state === "paid" ? { backgroundColor: `hsl(var(--paid) / ${(0.06 + 0.24 * (total / max)).toFixed(2)})` } : undefined}
    >
      {lead.state === "overdue" && <span className="mr-auto" aria-hidden="true">!</span>}
      {figure(total)}
    </button>
  );
}

/** Arrow keys walk the cells, stepping over empty ones. */
function moveFocus(event: React.KeyboardEvent<HTMLTableElement>) {
  const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
  const cell = (event.target as HTMLElement).closest<HTMLTableCellElement>("td");
  if (!step || !cell) return;
  const grid = Array.from(event.currentTarget.querySelectorAll<HTMLTableRowElement>("tr[data-row]"));
  let row = grid.indexOf(cell.parentElement as HTMLTableRowElement);
  let column = cell.cellIndex;
  event.preventDefault();
  for (;;) {
    row += step[0];
    column += step[1];
    const next = grid[row]?.cells[column];
    if (!next) return;
    const button = next.querySelector<HTMLButtonElement>("[data-cell]");
    if (button) return button.focus();
  }
}

export function YearGrid({ months, current, rows, schedule, onPay, onOpen }: YearGridProps) {
  const scroller = useRef<HTMLDivElement>(null);

  // On a narrow screen, open with this month next to the names.
  useEffect(() => {
    const box = scroller.current;
    const now = box?.querySelector<HTMLElement>('th[data-current="true"]');
    const names = box?.querySelector<HTMLElement>("thead th");
    if (box && now && names && box.scrollWidth > box.clientWidth) box.scrollLeft = now.offsetLeft - names.offsetWidth;
  }, []);

  const inWindow = rows.filter(r => months.includes(r.month));
  const byBill = new Map<number, MonthRow[]>();
  inWindow.forEach(row => byBill.set(row.bill.id, [...(byBill.get(row.bill.id) ?? []), row]));
  const billRows = Array.from(byBill.values());

  const sections = [
    {
      title: "Every month",
      bills: billRows.filter(list => isEveryMonth(list[0].bill))
        .sort((a, b) => Number(b[0].bill.defaultAmount) - Number(a[0].bill.defaultAmount)),
    },
    {
      title: "Yearly and periodic",
      bills: billRows.filter(list => !isEveryMonth(list[0].bill))
        .sort((a, b) => a[0].dueDate.getTime() - b[0].dueDate.getTime()),
    },
  ].filter(section => section.bills.length);

  // One cell is in the Tab order (arrow keys reach the rest): the last one
  // focused, else this month's first.
  const [active, setActive] = useState<string | null>(null);
  const cellKeys = sections.flatMap(section => section.bills)
    .flatMap(list => months.filter(month => list.some(r => r.month === month)).map(month => `${list[0].bill.id}|${month}`));
  const tabKey = active && cellKeys.includes(active)
    ? active
    : cellKeys.find(key => key.endsWith(`|${current}`)) ?? cellKeys[0];

  const totals = months.map(month => sum(inWindow.filter(r => r.month === month)));
  const highest = Math.max(1, ...totals);
  const usualPaydays = schedule?.type === "interval" ? Math.floor(30 / (schedule.intervalDays ?? 14)) : null;

  const sticky = "sticky left-0 z-10 bg-card text-left";
  const nowTint = (month: string) => month === current && "bg-now";

  return (
    <div ref={scroller} className="overflow-x-auto rounded-xl border border-border bg-card">
      <table onKeyDown={moveFocus} aria-label="Bills by month" className="w-full min-w-[1080px] table-fixed border-separate border-spacing-0 text-[13px]">
        <colgroup>
          <col className="w-32 min-[700px]:w-52" />
          {months.map(month => <col key={month} />)}
          <col className="w-24" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={clsx(sticky, "border-b border-border px-3 text-xs text-muted-foreground")}>Bill</th>
            {months.map(month => {
              const date = parseISO(`${month}-01`);
              const paydays = paydaysFor(schedule, month);
              const extra = usualPaydays !== null && paydays.length > usualPaydays;
              return (
                <th key={month} scope="col" data-current={month === current} className={clsx("border-b border-border py-1 pr-2 text-right align-top text-xs", nowTint(month))}>
                  <Link
                    href={month === current ? "/" : `/?month=${month}`}
                    className={clsx("hover:underline", month === current ? "font-bold text-mark" : "text-muted-foreground")}
                  >
                    {format(date, month.endsWith("-01") ? "MMM ''yy" : "MMM")}
                  </Link>
                  {paydays.length > 0 && (
                    <span
                      className={clsx("block whitespace-nowrap font-mono text-[10px]", extra ? "font-bold text-mark" : "font-medium text-muted-foreground")}
                      title={extra ? `${paydays.length} paydays this month` : "Paydays"}
                    >
                      {paydays.map(d => d.getDate()).join(" · ")}
                    </span>
                  )}
                </th>
              );
            })}
            <th scope="col" className="border-b border-border pr-3 text-right align-top text-xs text-muted-foreground">12 months</th>
          </tr>
        </thead>
        <tbody>
          {sections.flatMap(section => [
            <tr key={section.title}>
              <th colSpan={months.length + 2} className="border-b border-border px-3 pb-1 pt-3 text-left text-xs font-bold text-muted-foreground">
                <span className="sticky left-3">{section.title}</span>
              </th>
            </tr>,
            ...section.bills.map(list => {
              const { bill } = list[0];
              const CategoryIcon = getCategoryIcon(bill.category);
              const perMonth = months.map(month => list.filter(r => r.month === month));
              const max = Math.max(1, ...perMonth.map(sum));
              return (
                <tr key={bill.id} data-row>
                  <th scope="row" className={clsx(sticky, "border-b border-border px-3 font-normal")}>
                    <button type="button" onClick={() => onOpen(bill)} className="flex w-full items-center gap-2 text-left font-medium hover:underline coarse:min-h-11">
                      <CategoryIcon className="hidden h-4 w-4 shrink-0 text-muted-foreground min-[700px]:block" aria-hidden="true" />
                      <span className="truncate" title={bill.name}>{bill.name}</span>
                    </button>
                  </th>
                  {perMonth.map((items, i) => (
                    <td key={months[i]} className={clsx("h-8 border-b border-border px-0.5", nowTint(months[i]))}>
                      <Cell
                        items={items}
                        max={max}
                        tabbable={tabKey === `${bill.id}|${months[i]}`}
                        onActive={() => setActive(`${bill.id}|${months[i]}`)}
                        onPay={onPay}
                        onOpen={onOpen}
                      />
                    </td>
                  ))}
                  <td className="border-b border-border pr-3 text-right font-mono text-xs font-semibold tabular-nums">{figure(sum(list), 0)}</td>
                </tr>
              );
            }),
          ])}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className={clsx(sticky, "px-3 pb-2 align-bottom")}>Total</th>
            {totals.map((total, i) => (
              <td key={months[i]} className={clsx("px-0.5 pb-2 pt-3 text-right align-bottom font-mono text-xs font-bold tabular-nums [--bar:44px] min-[860px]:[--bar:clamp(56px,14vh,132px)]", nowTint(months[i]))}>
                <span
                  aria-hidden="true"
                  className={clsx("mx-1 mb-1.5 block rounded-t", months[i] === current ? "bg-sel" : "bg-paid/30")}
                  style={{ height: `calc(var(--bar) * ${total / highest})` }}
                />
                {figure(total, 0)}
              </td>
            ))}
            <td className="pb-2 pr-3 text-right align-bottom font-mono text-xs font-bold tabular-nums">
              {figure(sumAmounts(totals), 0)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
