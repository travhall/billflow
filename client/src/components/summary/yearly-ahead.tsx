import { Link } from "wouter";
import { format } from "date-fns";
import { ArrowRight, CaretRight } from "@phosphor-icons/react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { Bill } from "@shared/schema";
import { sumAmounts } from "@/lib/money";
import { formatCurrency } from "@/lib/utils";
import type { YearlyBill } from "@/lib/year-model";

const SHOWN = 4;

interface YearlyAheadProps {
  bills: YearlyBill[];
  setAside: number;
  onOpen: (bill: Bill) => void;
}

export function YearlyAhead({ bills, setAside, onOpen }: YearlyAheadProps) {
  const rest = bills.slice(SHOWN);
  const list = (items: YearlyBill[]) => (
    <ul>
      {items.map(({ bill, dueDate, amount }) => (
        <li key={bill.id} className="grid min-h-8 grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-2 border-b border-border text-[13px] last:border-b-0 coarse:min-h-11">
          <span className="font-mono text-xs text-muted-foreground">{format(dueDate, "MMM ''yy")}</span>
          <button type="button" onClick={() => onOpen(bill)} className="truncate text-left font-medium hover:underline coarse:min-h-11">
            {bill.name}
          </button>
          <span className="text-right font-mono font-semibold tabular-nums">{formatCurrency(amount)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <aside className="rounded-xl border border-border bg-card p-3 min-[520px]:p-4">
      <h2 className="flex justify-between gap-2 border-b border-border pb-1 text-xs font-bold text-muted-foreground">
        <span>Yearly bills ahead</span>
        <span>set aside <span className="font-mono">{formatCurrency(setAside)}</span>/mo</span>
      </h2>
      {list(bills.slice(0, SHOWN))}
      {rest.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="mt-3 flex w-full justify-between gap-2 border-b border-border pb-1 text-xs font-bold text-muted-foreground coarse:min-h-11 coarse:items-end [&[data-state=open]_svg]:rotate-90">
            <span className="flex items-center gap-1">{rest.length} more <CaretRight className="h-3 w-3" aria-hidden="true" /></span>
            <span className="font-mono">{formatCurrency(sumAmounts(rest.map(b => b.amount)))}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>{list(rest)}</CollapsibleContent>
        </Collapsible>
      )}
      <Link href="/year" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-mark hover:underline coarse:min-h-11">
        Every bill, every month <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </aside>
  );
}
