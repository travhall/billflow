import { usePayments } from "@/hooks/use-payments";
import { useBills, useReopenBill } from "@/hooks/use-bills";
import { Button } from "@/components/ui/button";
import { useBudgets, useUpsertBudget, useDeleteBudget } from "@/hooks/use-budgets";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency } from "@/lib/utils";
import { sumAmounts } from "@/lib/money";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { format, parseISO, subMonths, startOfMonth, endOfMonth, isWithinInterval } from "date-fns";
import { PencilSimple, Plus, X, Check, Trash, Flag, ArrowCounterClockwise } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { clsx } from "clsx";
import { getCategoryIcon } from "@/lib/category-icons";
import { parseCalendarDate } from "@/lib/calendar-date";

// Small inline icon buttons: 32px with a mouse, 44px on touch screens.
const ICON_BTN = "inline-flex items-center justify-center h-8 w-8 coarse:h-11 coarse:w-11 rounded hover:bg-muted";

const BILLS_SHOWN = 8;

function Panel({ title, note, className, children }: { title: string; note: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={clsx("min-w-0 rounded-xl border border-border bg-card p-3 min-[520px]:p-4", className)}>
      <h2 className="text-sm font-bold">{title}</h2>
      <p className="mb-3 text-xs text-muted-foreground">{note}</p>
      {children}
    </section>
  );
}

/** One ranked line: who, how much, and a bar measured against the biggest. */
function Ranked({ category, label, total, max }: { category: string; label: React.ReactNode; total: number; max: number }) {
  const Icon = getCategoryIcon(category);
  return (
    <li className="flex items-center gap-2.5">
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex justify-between gap-3 text-[13px]">
          <span className="truncate font-medium">{label}</span>
          <span className="shrink-0 font-mono font-semibold tabular-nums">{formatCurrency(total)}</span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-paid/60" style={{ width: `${(total / max) * 100}%` }} />
        </div>
      </div>
    </li>
  );
}

function MonthTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-sm">
      <p className="font-semibold text-foreground">{label}</p>
      <p className="font-mono font-bold text-mark">{formatCurrency(payload[0].value)}</p>
    </div>
  );
}

export default function Analytics() {
  const { data: payments, isLoading: paymentsLoading } = usePayments();
  const { data: bills, isLoading: billsLoading } = useBills();
  const { data: budgets, isLoading: budgetsLoading } = useBudgets();
  const upsertBudget = useUpsertBudget();
  const deleteBudget = useDeleteBudget();
  const reopenBill = useReopenBill();

  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [allBills, setAllBills] = useState(false);

  const isLoading = paymentsLoading || billsLoading || budgetsLoading;

  const derived = useMemo(() => {
    const paidPayments = (payments ?? []).filter(p => p.status === "paid" && p.paidDate);
    const billMap = new Map((bills ?? []).map(b => [b.id, b]));
    const budgetMap = new Map((budgets ?? []).map(b => [b.category, b]));

    // ── Monthly spending: last 6 months ─────────────────────────────────────
    const now = new Date();
    const monthlyData = Array.from({ length: 6 }, (_, i) => {
      const month = subMonths(now, 5 - i);
      const start = startOfMonth(month);
      const end = endOfMonth(month);
      const total = sumAmounts(
        paidPayments
          .filter(p => {
            const d = parseISO(p.paidDate as unknown as string);
            return isWithinInterval(d, { start, end });
          })
          .map(p => p.amount)
      );
      return { month: format(month, "MMM"), total };
    });

    // ── Category breakdown ───────────────────────────────────────────────────
    const categoryAmounts = new Map<string, string[]>();
    paidPayments.forEach(p => {
      const category = billMap.get(p.billId)?.category ?? "Other";
      categoryAmounts.set(category, [...(categoryAmounts.get(category) ?? []), p.amount]);
    });
    const categoryData = Array.from(categoryAmounts.entries())
      .map(([name, amounts]) => ({ name, value: sumAmounts(amounts) }))
      .sort((a, b) => b.value - a.value);

    // ── Summary stats ────────────────────────────────────────────────────────
    const totalSpent = sumAmounts(paidPayments.map(p => p.amount));

    const thisYear = now.getFullYear();
    const totalThisYear = sumAmounts(
      paidPayments
        .filter(p => new Date(p.paidDate as unknown as string).getFullYear() === thisYear)
        .map(p => p.amount)
    );

    const monthsWithData = monthlyData.filter(m => m.total > 0).length || 1;
    const avgMonthly = monthlyData.reduce((sum, m) => sum + m.total, 0) / monthsWithData;

    const billAmounts = new Map<number, string[]>();
    paidPayments.forEach(p => {
      billAmounts.set(p.billId, [...(billAmounts.get(p.billId) ?? []), p.amount]);
    });
    const billTotals = new Map(
      Array.from(billAmounts.entries()).map(([billId, amounts]) => [billId, sumAmounts(amounts)])
    );
    const rankedBills = Array.from(billTotals.entries()).sort((a, b) => b[1] - a[1]);

    // ── Budget limits: this month's spending per category ───────────────────
    const thisMonthStart = startOfMonth(now);
    const thisMonthEnd = endOfMonth(now);
    const thisMonthAmounts = new Map<string, string[]>();
    paidPayments.forEach(p => {
      if (!p.paidDate) return;
      const d = parseISO(p.paidDate as unknown as string);
      if (isWithinInterval(d, { start: thisMonthStart, end: thisMonthEnd })) {
        const cat = billMap.get(p.billId)?.category ?? "Other";
        thisMonthAmounts.set(cat, [...(thisMonthAmounts.get(cat) ?? []), p.amount]);
      }
    });
    const thisMonthByCategory = new Map(
      Array.from(thisMonthAmounts.entries()).map(([cat, amounts]) => [cat, sumAmounts(amounts)])
    );

    // ── Ended bills: lifetime summary per bill, most recently ended first ───
    const endedBills = (bills ?? [])
      .filter(b => b.endedAt)
      .map(bill => {
        const billPayments = paidPayments.filter(p => p.billId === bill.id);
        const firstPaid = billPayments.reduce<Date | null>((min, p) => {
          const d = parseISO(p.paidDate as unknown as string);
          return !min || d < min ? d : min;
        }, null);
        return {
          bill,
          endedAt: parseCalendarDate(bill.endedAt),
          firstPaid,
          count: billPayments.length,
          total: billTotals.get(bill.id) ?? 0,
        };
      })
      .sort((a, b) => b.endedAt.getTime() - a.endedAt.getTime());

    return { billMap, budgetMap, monthlyData, categoryData, totalSpent, totalThisYear, thisYear, avgMonthly, rankedBills, thisMonthByCategory, endedBills };
  }, [payments, bills, budgets]);

  const { billMap, budgetMap, monthlyData, categoryData, totalSpent, totalThisYear, thisYear, avgMonthly, rankedBills, thisMonthByCategory, endedBills } = derived;

  if (isLoading) {
    return (
      <>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-96 rounded-xl" />
      </>
    );
  }

  const allCategories = [...new Set((bills ?? []).map(b => b.category))].sort();

  function startEditing(category: string) {
    const budget = budgetMap.get(category);
    setEditValue(budget ? String(Number(budget.monthlyLimit)) : "");
    setEditingCategory(category);
  }

  function handleSaveLimit(e: React.FormEvent, category: string) {
    e.preventDefault();
    const parsed = parseFloat(editValue);
    if (!isNaN(parsed) && parsed > 0) {
      upsertBudget.mutate({ category, monthlyLimit: parsed.toFixed(2) });
    }
    setEditingCategory(null);
  }

  const [topId, topAmount] = rankedBills[0] ?? [undefined, 0];
  const stats = [
    { label: "All time", value: formatCurrency(totalSpent), sub: "Paid so far" },
    { label: "This year", value: formatCurrency(totalThisYear), sub: String(thisYear) },
    { label: "Monthly average", value: formatCurrency(avgMonthly), sub: "Last 6 months" },
    { label: "Biggest bill", value: topId === undefined ? "—" : billMap.get(topId)?.name ?? "Unknown", sub: topAmount ? `${formatCurrency(topAmount)} total` : "No data" },
  ];
  const categoryMax = categoryData[0]?.value || 1;

  return (
    <>
      <div>
        <h1 tabIndex={-1} className="outline-none text-[21px] font-bold leading-tight min-[520px]:text-2xl">Analytics</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">What you've paid, and where it goes</p>
      </div>

      {/* One strip; the 1px gaps over a border-colored backing draw the dividers. */}
      <dl className="!mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-4">
        {stats.map(({ label, value, sub }) => (
          <div key={label} className="bg-card p-3 min-[520px]:p-4">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words font-mono text-lg font-bold leading-snug min-[520px]:text-2xl">{value}</dd>
            <dd className="text-xs text-muted-foreground">{sub}</dd>
          </div>
        ))}
      </dl>

      <div className="!mt-3 grid gap-3 lg:grid-cols-3">
        <Panel title="Monthly spending" note="Paid bills over the last 6 months" className="flex flex-col lg:col-span-2">
          {monthlyData.every(m => m.total === 0) ? (
            <p className="py-20 text-center text-sm text-muted-foreground">No paid bills in the last 6 months.</p>
          ) : (
            <div className="min-h-[clamp(220px,38vh,420px)] flex-1">
              <ResponsiveContainer width="100%" height="100%" minHeight={220}>
                <BarChart data={monthlyData} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="month" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis width={52} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={v => `$${v}`} />
                  <Tooltip content={<MonthTooltip />} cursor={{ fill: "hsl(var(--muted))" }} />
                  <Bar dataKey="total" radius={[4, 4, 0, 0]} fill="hsl(var(--brand))" maxBarSize={72} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="By category" note="All-time spending">
          {categoryData.length === 0 ? (
            <p className="py-20 text-center text-sm text-muted-foreground">No data yet.</p>
          ) : (
            <ul className="space-y-3">
              {categoryData.map(({ name, value }) => (
                <Ranked key={name} category={name} label={name} total={value} max={categoryMax} />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="!mt-3 grid items-start gap-3 lg:grid-cols-2">
        {allCategories.length > 0 && (
          <Panel title="Monthly budget limits" note="Cap a category and track this month against it">
            <div className="space-y-3">
              {allCategories.map(category => {
                const budget = budgetMap.get(category);
                const spent = thisMonthByCategory.get(category) ?? 0;
                const limit = budget ? Number(budget.monthlyLimit) : null;
                const pct = limit ? Math.min(100, (spent / limit) * 100) : 0;
                const isOver = limit !== null && spent > limit;
                const isNear = limit !== null && pct >= 80 && !isOver;
                const isEditing = editingCategory === category;
                const Icon = getCategoryIcon(category);

                return (
                  <div key={category} className="flex items-start gap-2.5">
                    <Icon className="mt-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-medium">{category}</span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {isEditing ? (
                            <form onSubmit={(e) => handleSaveLimit(e, category)} className="flex items-center gap-1">
                              <span className="text-xs text-muted-foreground">$</span>
                              <input
                                type="number"
                                min="1"
                                step="any"
                                value={editValue}
                                onChange={e => setEditValue(e.target.value)}
                                onKeyDown={e => e.key === "Escape" && setEditingCategory(null)}
                                autoFocus
                                aria-label={`${category} monthly limit in dollars`}
                                className="h-8 w-20 rounded-md border border-input bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring coarse:h-11"
                                data-testid={`input-budget-${category}`}
                              />
                              <button type="submit" className={clsx(ICON_BTN, "text-emerald-700 dark:text-emerald-400")} title="Save" aria-label={`Save ${category} limit`}>
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              {budget && (
                                <button
                                  type="button"
                                  onClick={() => { deleteBudget.mutate(budget.id); setEditingCategory(null); }}
                                  className={clsx(ICON_BTN, "text-rose-700 dark:text-rose-400")}
                                  title="Remove limit"
                                  aria-label={`Remove ${category} limit`}
                                >
                                  <Trash className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button type="button" onClick={() => setEditingCategory(null)} className={clsx(ICON_BTN, "text-muted-foreground")} title="Cancel" aria-label="Cancel editing limit">
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </form>
                          ) : (
                            <>
                              <span className={clsx(
                                "font-mono text-xs font-semibold tabular-nums",
                                isOver ? "text-rose-700 dark:text-rose-400" : isNear ? "text-amber-800 dark:text-amber-400" : "text-muted-foreground"
                              )}>
                                {formatCurrency(spent)}
                                {limit !== null && <span className="font-normal text-muted-foreground"> / {formatCurrency(limit)}</span>}
                              </span>
                              <button
                                type="button"
                                onClick={() => startEditing(category)}
                                className={clsx(ICON_BTN, "text-muted-foreground transition-colors hover:text-foreground")}
                                title={limit !== null ? "Edit limit" : "Set limit"}
                                aria-label={`${limit !== null ? "Edit" : "Set"} ${category} limit`}
                                data-testid={`button-budget-edit-${category}`}
                              >
                                {limit !== null ? <PencilSimple className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {limit !== null && (
                        <>
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className={clsx("h-full rounded-full", isOver ? "bg-rose-500" : isNear ? "bg-amber-500" : "bg-primary")}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          {isOver && (
                            <p className="mt-0.5 text-xs text-rose-700 dark:text-rose-400">Over by {formatCurrency(spent - limit)} this month</p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>
        )}

        {rankedBills.length > 0 && (
          <Panel title="Bills by total paid" note="Everything paid to each bill, all time">
            <ul className="space-y-3">
              {(allBills ? rankedBills : rankedBills.slice(0, BILLS_SHOWN)).map(([billId, total]) => {
                const bill = billMap.get(billId);
                return (
                  <Ranked
                    key={billId}
                    category={bill?.category ?? "Other"}
                    label={<>{bill?.name ?? "Unknown"}{bill?.endedAt && <span className="ml-2 text-xs font-normal text-muted-foreground">Ended</span>}</>}
                    total={total}
                    max={topAmount}
                  />
                );
              })}
            </ul>
            {rankedBills.length > BILLS_SHOWN && (
              <Button variant="ghost" size="sm" className="mt-2 coarse:h-11" onClick={() => setAllBills(v => !v)}>
                {allBills ? "Show fewer" : `Show all ${rankedBills.length}`}
              </Button>
            )}
          </Panel>
        )}
      </div>

      {endedBills.length > 0 && (
        <Panel title="Ended bills" note="Closed with a final payment, and what each cost over its lifetime" className="!mt-3">
          <div className="divide-y divide-border">
            {endedBills.map(({ bill, endedAt, firstPaid, count, total }) => (
              <div key={bill.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <Flag className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{bill.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {bill.category} · Ended {format(endedAt, "MMM d, yyyy")}
                    {firstPaid && ` · ${count} payment${count !== 1 ? "s" : ""} since ${format(firstPaid, "MMM yyyy")}`}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[13px] font-bold tabular-nums">{formatCurrency(total)}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 gap-1.5 text-muted-foreground coarse:h-11"
                  aria-label={`Reopen ${bill.name}`}
                  disabled={reopenBill.isPending}
                  onClick={() => {
                    if (window.confirm(`Reopen ${bill.name}? It returns to the dashboard with its next cycle queued.`)) {
                      reopenBill.mutate(bill.id);
                    }
                  }}
                  data-testid={`button-reopen-bill-${bill.id}`}
                >
                  <ArrowCounterClockwise className="h-3.5 w-3.5" />
                  Reopen
                </Button>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}
