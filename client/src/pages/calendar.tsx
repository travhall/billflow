import { useMemo, useState } from "react";
import { useBills } from "@/hooks/use-bills";
import { usePayments } from "@/hooks/use-payments";
import { usePaySchedule, useUpsertPaySchedule } from "@/hooks/use-pay-schedule";
import { Layout } from "@/components/layout";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { clsx } from "clsx";
import {
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  isBefore,
  isToday,
  startOfDay,
  parseISO,
  format,
} from "date-fns";
import { type Bill, type Payment, type PaySchedule } from "@shared/schema";
import { getDueDateForMonth, getPaydaysInMonth, type PayScheduleInput } from "@shared/date-utils";
import { getCategoryColor } from "@/lib/category-colors";
import { formatCurrency } from "@/lib/utils";
import { ChevronLeft, ChevronRight, DollarSign, Pencil } from "lucide-react";

function getMonthDueDate(bill: Bill, monthDate: Date): Date | null {
  if (bill.frequency === "yearly" && bill.dueMonth !== monthDate.getMonth() + 1) {
    return null;
  }
  return getDueDateForMonth(bill, monthDate);
}

function toScheduleInput(schedule: PaySchedule): PayScheduleInput {
  if (schedule.type === "monthly") {
    return { type: "monthly", daysOfMonth: schedule.daysOfMonth ?? [] };
  }
  return {
    type: "interval",
    anchorDate: parseISO(schedule.anchorDate as unknown as string),
    intervalDays: schedule.intervalDays ?? 14,
  };
}

function ordinal(n: number): string {
  const suffix = ["th", "st", "nd", "rd"][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10];
  return `${n}${suffix}`;
}

function describeSchedule(schedule: PaySchedule): string {
  if (schedule.type === "monthly") {
    return `Every ${(schedule.daysOfMonth ?? []).map(ordinal).join(" and ")} of the month`;
  }
  const anchor = format(parseISO(schedule.anchorDate as unknown as string), "MMM d");
  return `Every ${schedule.intervalDays} days, starting ${anchor}`;
}

type DayBill = { bill: Bill; amount: string; status: "paid" | "overdue" | "pending" };

function PayScheduleForm({
  initial,
  onDone,
}: {
  initial?: PaySchedule;
  onDone: () => void;
}) {
  const [type, setType] = useState<"interval" | "monthly">(initial?.type ?? "interval");
  const [anchorDate, setAnchorDate] = useState(
    initial?.type === "interval" && initial.anchorDate
      ? format(parseISO(initial.anchorDate as unknown as string), "yyyy-MM-dd")
      : format(new Date(), "yyyy-MM-dd")
  );
  const [intervalDays, setIntervalDays] = useState(String(initial?.type === "interval" ? initial.intervalDays ?? 14 : 14));
  const [daysOfMonth, setDaysOfMonth] = useState(
    initial?.type === "monthly" ? (initial.daysOfMonth ?? []).join(", ") : "1, 15"
  );
  const upsert = useUpsertPaySchedule();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (type === "interval") {
      const interval = Number(intervalDays);
      if (!anchorDate || !Number.isFinite(interval) || interval <= 0) return;
      upsert.mutate(
        { type: "interval", anchorDate: new Date(`${anchorDate}T00:00:00`), intervalDays: Math.round(interval) },
        { onSuccess: onDone }
      );
    } else {
      const days = daysOfMonth
        .split(",")
        .map((d) => Number(d.trim()))
        .filter((d) => Number.isFinite(d) && d >= 1 && d <= 31);
      if (days.length === 0) return;
      upsert.mutate({ type: "monthly", daysOfMonth: days }, { onSuccess: onDone });
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex gap-1.5">
        <Button type="button" size="sm" variant={type === "interval" ? "default" : "outline"} onClick={() => setType("interval")}>
          Every N days
        </Button>
        <Button type="button" size="sm" variant={type === "monthly" ? "default" : "outline"} onClick={() => setType("monthly")}>
          Fixed day(s) of month
        </Button>
      </div>

      {type === "interval" ? (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="anchor-date" className="text-xs">A confirmed payday</Label>
            <Input id="anchor-date" type="date" value={anchorDate} onChange={(e) => setAnchorDate(e.target.value)} className="w-40 h-8" required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="interval-days" className="text-xs">Days between paydays</Label>
            <Input id="interval-days" type="number" min={1} step={1} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value)} className="w-28 h-8" required />
          </div>
        </div>
      ) : (
        <div className="space-y-1">
          <Label htmlFor="days-of-month" className="text-xs">Day(s) of the month (comma-separated)</Label>
          <Input id="days-of-month" type="text" placeholder="1, 15" value={daysOfMonth} onChange={(e) => setDaysOfMonth(e.target.value)} className="w-40 h-8" required />
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="outline" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={upsert.isPending}>{upsert.isPending ? "Saving…" : "Save"}</Button>
      </div>
    </form>
  );
}

export default function CalendarPage() {
  const { data: bills, isLoading: billsLoading } = useBills();
  const { data: payments, isLoading: paymentsLoading } = usePayments();
  const { data: schedule, isLoading: scheduleLoading } = usePaySchedule();

  const [monthDate, setMonthDate] = useState(() => startOfMonth(new Date()));
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);

  const paymentsByBillAndMonth = useMemo(() => {
    const map = new Map<string, Payment>();
    for (const p of payments ?? []) {
      const d = parseISO(p.dueDate as unknown as string);
      const key = `${p.billId}-${d.getFullYear()}-${d.getMonth()}`;
      map.set(key, p);
    }
    return map;
  }, [payments]);

  const today = startOfDay(new Date());

  const billsByDay = useMemo(() => {
    const map = new Map<string, DayBill[]>();
    const activeBills = (bills ?? []).filter((b) => !b.archived);

    for (const bill of activeBills) {
      const dueDate = getMonthDueDate(bill, monthDate);
      if (!dueDate) continue;

      const key = `${bill.id}-${monthDate.getFullYear()}-${monthDate.getMonth()}`;
      const payment = paymentsByBillAndMonth.get(key);
      const amount = payment?.amount ?? bill.defaultAmount;

      let status: "paid" | "overdue" | "pending";
      if (payment?.status === "paid") {
        status = "paid";
      } else if (isBefore(dueDate, today)) {
        status = "overdue";
      } else {
        status = "pending";
      }

      const dayKey = format(dueDate, "yyyy-MM-dd");
      const entry = map.get(dayKey) ?? [];
      entry.push({ bill, amount, status });
      map.set(dayKey, entry);
    }

    return map;
  }, [bills, monthDate, paymentsByBillAndMonth, today]);

  const paydays = useMemo(() => {
    if (!schedule) return [];
    return getPaydaysInMonth(toScheduleInput(schedule), monthDate.getFullYear(), monthDate.getMonth());
  }, [schedule, monthDate]);

  const gridDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(monthDate));
    const end = endOfWeek(endOfMonth(monthDate));
    return eachDayOfInterval({ start, end });
  }, [monthDate]);

  const selectedDayBills = selectedDate ? billsByDay.get(format(selectedDate, "yyyy-MM-dd")) ?? [] : [];
  // Categories with a bill due this month, for the legend under the grid.
  const monthCategories = Array.from(
    new Set(
      gridDays
        .filter((d) => isSameMonth(d, monthDate))
        .flatMap((d) => billsByDay.get(format(d, "yyyy-MM-dd")) ?? [])
        .map(({ bill }) => bill.category)
    )
  ).sort((a, b) => a.localeCompare(b));

  if (billsLoading || paymentsLoading || scheduleLoading) {
    return (
      <Layout>
        <div className="space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-display font-bold text-foreground">Calendar</h1>
        </div>

        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between px-4 py-2.5 border-b border-border">
            <div className="flex items-center justify-between sm:justify-start gap-2">
              <Button variant="outline" size="icon" className="h-9 w-9 coarse:h-11 coarse:w-11" onClick={() => setMonthDate((d) => subMonths(d, 1))} aria-label="Previous month">
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <h2 className="text-sm font-display font-bold text-foreground sm:w-32 text-center" aria-live="polite">
                {format(monthDate, "MMMM yyyy")}
              </h2>
              <Button variant="outline" size="icon" className="h-9 w-9 coarse:h-11 coarse:w-11" onClick={() => setMonthDate((d) => addMonths(d, 1))} aria-label="Next month">
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <button
              onClick={() => setScheduleDialogOpen(true)}
              aria-label={schedule ? `Pay schedule: ${describeSchedule(schedule)}. Edit` : "Set your pay schedule"}
              className="flex items-center justify-center sm:justify-start gap-1.5 min-h-9 coarse:min-h-11 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <DollarSign className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{schedule ? describeSchedule(schedule) : "Set your pay schedule"}</span>
              <Pencil className="h-3 w-3 shrink-0" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-7 border-b border-border">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="px-1 sm:px-2 py-1.5 text-center text-xs font-semibold text-muted-foreground">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {gridDays.map((day) => {
              const dayKey = format(day, "yyyy-MM-dd");
              const dayBills = billsByDay.get(dayKey) ?? [];
              const isPayday = paydays.some((p) => isSameDay(p, day));
              const inMonth = isSameMonth(day, monthDate);

              const hasActivity = dayBills.length > 0 || isPayday;

              return (
                <button
                  key={dayKey}
                  onClick={() => hasActivity && setSelectedDate(day)}
                  disabled={!hasActivity}
                  aria-label={
                    hasActivity
                      ? `${format(day, "EEEE, MMMM d")}: ${dayBills.length} ${dayBills.length === 1 ? "bill" : "bills"} due${isPayday ? ", payday" : ""}`
                      : format(day, "EEEE, MMMM d")
                  }
                  className={clsx(
                    "min-h-20 border-b border-r border-border p-1.5 text-left flex flex-col gap-1 transition-colors",
                    hasActivity && "hover:bg-muted/30 cursor-pointer",
                    !hasActivity && "cursor-default",
                    !inMonth && "bg-muted/10 text-muted-foreground/50",
                    isPayday && "bg-emerald-500/5"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={clsx(
                        "text-xs font-semibold h-5 w-5 flex items-center justify-center rounded-full",
                        isToday(day) && "bg-primary text-primary-foreground"
                      )}
                    >
                      {format(day, "d")}
                    </span>
                    {isPayday && <DollarSign className="h-3 w-3 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />}
                  </div>
                  <div className="flex flex-wrap gap-1" aria-hidden="true">
                    {dayBills.slice(0, 4).map(({ bill }) => (
                      <span
                        key={bill.id}
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: getCategoryColor(bill.category) }}
                        title={bill.name}
                      />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 border-t border-border text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <DollarSign className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" /> Payday
            </span>
            {monthCategories.map((category) => (
              <span key={category} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: getCategoryColor(category) }} aria-hidden="true" />
                {category}
              </span>
            ))}
            <span className="sm:ml-auto">Tap a day to see its bills</span>
          </div>
        </div>
      </div>

      <Dialog open={scheduleDialogOpen} onOpenChange={setScheduleDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pay schedule</DialogTitle>
            <DialogDescription>
              We'll compute payday occurrences from this and mark them on the calendar.
            </DialogDescription>
          </DialogHeader>
          <PayScheduleForm initial={schedule ?? undefined} onDone={() => setScheduleDialogOpen(false)} />
        </DialogContent>
      </Dialog>

      <Sheet open={selectedDate !== null} onOpenChange={(open) => !open && setSelectedDate(null)}>
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto">
          {selectedDate && (
            <>
              <SheetHeader className="pt-2 pr-8">
                <SheetTitle className="flex items-center gap-2">
                  {format(selectedDate, "EEEE, MMMM d")}
                  {paydays.some((p) => isSameDay(p, selectedDate)) && (
                    <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20">
                      Payday
                    </Badge>
                  )}
                </SheetTitle>
              </SheetHeader>
              <div className="mt-4">
                {selectedDayBills.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No bills due this day.</p>
                ) : (
                  <div className="divide-y divide-border">
                    {selectedDayBills.map(({ bill, amount, status }) => (
                      <div key={bill.id} className="flex items-center gap-3 py-3">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: getCategoryColor(bill.category) }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{bill.name}</p>
                          <p className="text-xs text-muted-foreground">{bill.category}</p>
                        </div>
                        <p className="text-sm font-display font-bold text-foreground">{formatCurrency(Number(amount))}</p>
                        <Badge
                          variant="outline"
                          className={clsx(
                            "text-[10px] font-semibold capitalize h-4 px-1.5",
                            status === "paid" && "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
                            status === "overdue" && "bg-rose-500/10 text-rose-500 border-rose-500/20",
                            status === "pending" && "bg-amber-500/10 text-amber-600 border-amber-500/20"
                          )}
                        >
                          {status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </Layout>
  );
}
