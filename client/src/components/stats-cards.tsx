import { Card, CardContent } from "@/components/ui/card";
import { TrendingUp, Clock, AlertCircle, CheckCircle2 } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface StatsCardsProps {
  totalDue: number;
  totalPaid: number;
  totalPending: number;
  overdueCount: number;
  /** Month the totals cover, e.g. "December 2026" — used for the screen-reader label. */
  monthLabel: string;
  /** Just the month name, e.g. "December". */
  monthName: string;
  /** Upcoming-month preview: swaps the status badge for a neutral projected one. */
  isProjection?: boolean;
}

function StatusBadge({ isProjection, overdueCount, totalPending }: { isProjection: boolean; overdueCount: number; totalPending: number }) {
  const base = "inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold";
  if (isProjection) {
    return (
      <div className={`${base} bg-muted text-muted-foreground`}>
        <Clock className="w-3 h-3" aria-hidden="true" />
        Projected, not yet due
      </div>
    );
  }
  if (overdueCount > 0) {
    return (
      <div role="status" className={`${base} bg-rose-500/10 text-rose-600 dark:text-rose-400`}>
        <AlertCircle className="w-3 h-3" aria-hidden="true" />
        {overdueCount} overdue
      </div>
    );
  }
  if (totalPending <= 0) {
    return (
      <div className={`${base} bg-emerald-500/10 text-emerald-700 dark:text-emerald-400`}>
        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
        All paid
      </div>
    );
  }
  return (
    <div className={`${base} bg-emerald-500/10 text-emerald-700 dark:text-emerald-400`}>
      <TrendingUp className="w-3 h-3" aria-hidden="true" />
      On track
    </div>
  );
}

export function StatsCards({ totalDue, totalPaid, totalPending, overdueCount, monthLabel, isProjection = false }: StatsCardsProps) {
  const percentPaid = totalDue > 0 ? Math.round((totalPaid / totalDue) * 100) : 0;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
      <Card className="md:col-span-2 overflow-hidden bg-slate-950 text-white border-0 dark:border dark:border-border shadow-lg relative">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-transparent to-transparent opacity-50" aria-hidden="true" />
        <CardContent className="p-6 md:p-8 relative">
          <p className="text-slate-300 text-sm font-medium mb-1">Budget</p>
          <p className="text-4xl md:text-5xl font-display font-bold text-white leading-tight tabular-nums">
            {formatCurrency(totalDue)}
          </p>

          <div className="mt-6 space-y-3">
            <div
              className="h-3 bg-white/10 rounded-full overflow-hidden"
              role="progressbar"
              aria-label={`${monthLabel} bills paid`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percentPaid}
            >
              <div
                className="h-full bg-gradient-to-r from-primary to-violet-400 transition-[width] duration-700 ease-out"
                style={{ width: `${percentPaid}%` }}
              />
            </div>
            <div className="flex justify-between items-baseline text-sm">
              <span className="text-slate-300 font-medium">{percentPaid}% paid</span>
              <span className="text-white font-semibold tabular-nums">{formatCurrency(totalPaid)} of {formatCurrency(totalDue)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden bg-white dark:bg-card border border-border shadow-sm">
        <CardContent className="p-6 md:p-8 flex h-full flex-col">
          <p className="text-muted-foreground text-sm font-medium mb-1">Remaining</p>
          <p className="text-3xl font-display font-bold text-foreground tabular-nums">
            {formatCurrency(totalPending)}
          </p>
          <div className="mt-auto pt-6">
            <StatusBadge isProjection={isProjection} overdueCount={overdueCount} totalPending={totalPending} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
