import { useEffect, useRef } from "react";
import { format, parseISO } from "date-fns";
import { clsx } from "clsx";
import { formatCurrency } from "@/lib/utils";

export type StripMonth = { month: string; total: number };

interface MonthStripProps {
  months: StripMonth[];
  current: string;
  selected: string;
  onSelect: (month: string) => void;
}

const compact = (total: number) => (total >= 1000 ? `$${(total / 1000).toFixed(1)}k` : `$${Math.round(total)}`);

export function MonthStrip({ months, current, selected, onSelect }: MonthStripProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...months.map(m => m.total));

  // Keep the selection in view when the strip scrolls sideways.
  useEffect(() => {
    const box = scroller.current;
    const item = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box && item) box.scrollLeft = item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2;
  }, [selected]);

  const move = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const next = step && months[months.findIndex(m => m.month === selected) + step];
    if (!next) return;
    event.preventDefault();
    onSelect(next.month);
    scroller.current?.querySelector<HTMLElement>(`[data-month="${next.month}"]`)?.focus();
  };

  return (
    // --bar is the tallest bar. It grows with the window once there is room to spare.
    <div className="rounded-xl border border-border bg-card p-1.5 [--bar:22px] min-[860px]:[--bar:clamp(56px,16vh,150px)]">
      <div ref={scroller} role="group" aria-label="Pick a month" onKeyDown={move} className="relative flex overflow-x-auto [scrollbar-width:none]">
        {months.map(({ month, total }) => {
          const date = parseISO(`${month}-01`);
          const isSelected = month === selected;
          const label = `${format(date, "MMMM yyyy")}, ${formatCurrency(total)}`;
          return (
            <button
              key={month}
              type="button"
              data-month={month}
              aria-pressed={isSelected}
              aria-label={label}
              title={label}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelect(month)}
              className={clsx(
                "grid min-w-[58px] flex-1 justify-items-center gap-0.5 rounded-lg py-1",
                isSelected ? "bg-now ring-[1.5px] ring-inset ring-sel" : "hover:bg-muted",
              )}
            >
              <span className={clsx("text-[11px] leading-4", isSelected ? "font-bold text-mark" : "text-muted-foreground")}>
                {format(date, month.endsWith("-01") ? "MMM ''yy" : "MMM")}
              </span>
              <span className="flex h-[var(--bar)] items-end" aria-hidden="true">
                <span
                  className={clsx(
                    "block w-[22px] rounded-t-sm min-[860px]:w-9",
                    month < current && "bg-paid/30",
                    month === current && "bg-brand",
                    month > current && "border border-b-0 border-dashed border-muted-foreground",
                  )}
                  style={{ height: `max(3px, calc(var(--bar) * ${total / max}))` }}
                />
              </span>
              <span className="font-mono text-[11px] font-semibold leading-4">{compact(total)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
