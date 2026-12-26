import { useState } from "react";
import { format } from "date-fns";
import { parseCalendarDate } from "@/lib/calendar-date";
import type { PaySchedule } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { usePaySchedule, useUpsertPaySchedule } from "@/hooks/use-pay-schedule";
import { describeSchedule, scheduleStatus } from "@/lib/pay-schedule";

export function PayScheduleForm({
  initial,
  onDone,
}: {
  initial?: PaySchedule;
  onDone: () => void;
}) {
  const [type, setType] = useState<"interval" | "monthly">(initial?.type ?? "interval");
  const [anchorDate, setAnchorDate] = useState(
    initial?.type === "interval" && initial.anchorDate
      ? format(parseCalendarDate(initial.anchorDate), "yyyy-MM-dd")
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

export function PayScheduleSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: schedule, isError, refetch } = usePaySchedule();
  const status = scheduleStatus(schedule, isError);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-[420px]">
        <SheetHeader className="mb-5 text-left">
          <SheetTitle>Pay schedule</SheetTitle>
          <SheetDescription>
            {schedule ? describeSchedule(schedule) : "Paydays show up beside your bills once this is set."}
          </SheetDescription>
        </SheetHeader>
        {/* No form until the saved schedule is known: saving over it would replace it. */}
        {status === "set" || status === "unset" ? (
          <PayScheduleForm initial={schedule ?? undefined} onDone={() => onOpenChange(false)} />
        ) : status === "failed" ? (
          <div role="alert" className="space-y-3">
            <p className="text-sm">Your pay schedule didn't load.</p>
            <Button type="button" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
      </SheetContent>
    </Sheet>
  );
}
