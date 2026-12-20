import { useBills } from "@/hooks/use-bills";
import { usePayments } from "@/hooks/use-payments";
import { Layout } from "@/components/layout";
import { StatsCards } from "@/components/stats-cards";
import { BillTable, type BillStatusItem, type SortConfig } from "@/components/bill-table";
import { CreateBillDialog, useCreateBillStore } from "@/components/create-bill-dialog";
import { ImportBillsDialog } from "@/components/import-bills-dialog";
import { MarkPaidDialog, useMarkPaidDialog } from "@/components/mark-paid-dialog";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";
import { BillHistorySheet } from "@/components/bill-history-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { type Bill } from "@shared/schema";
import { startOfMonth, isSameYear, startOfDay, addMonths, format } from "date-fns";
import { sumAmounts } from "@/lib/money";
import { getBillCycleStatus } from "@/lib/bill-status";
import { getBillsForMonth } from "@/lib/month-budget";
import { getDueDateForMonth, isEveryMonth } from "@shared/date-utils";
import { useMemo, useEffect, useState, useRef } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, X, CreditCard, FlaskConical, Bell, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { sendTestNotification, getNotificationPermission, requestNotificationPermission } from "@/lib/notifications";
import { useDeleteBill } from "@/hooks/use-bills";
import { useRevertPayment } from "@/hooks/use-payments";
import { formatCurrency } from "@/lib/utils";
import { Input } from "@/components/ui/input";

/** How many months ahead the budget view can be paged. */
const MAX_MONTHS_AHEAD = 12;



export default function Dashboard() {
  const { data: bills, isLoading: billsLoading } = useBills();
  const { data: payments, isLoading: paymentsLoading } = usePayments();
  const { openDialog } = useMarkPaidDialog();
  const deleteBill = useDeleteBill();
  const revertMutation = useRevertPayment();
  const [sortConfig, setSortConfig] = useState<SortConfig>(null);
  const [historyBill, setHistoryBill] = useState<Bill | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [demoOverdue, setDemoOverdue] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [notifPermission, setNotifPermission] = useState(getNotificationPermission());
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "pending" | "overdue">("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  // 0 = this month; >0 previews an upcoming month's budget (no paging into the past — History covers that).
  const [monthOffset, setMonthOffset] = useState(0);
  const viewMonth = useMemo(() => addMonths(startOfMonth(new Date()), monthOffset), [monthOffset]);
  const searchRef = useRef<HTMLInputElement>(null);
  const { openDialog: openAddBill } = useCreateBillStore();

  useKeyboardShortcuts({
    onOpenAddBill: openAddBill,
    onFocusSearch: () => searchRef.current?.focus(),
  });

  const handleSort = (key: string) => {
    setSortConfig(prev => {
      if (prev?.key === key) {
        if (prev.direction === 'asc') return { key, direction: 'desc' };
        return null;
      }
      return { key, direction: 'asc' };
    });
  };

  const processedData = useMemo(() => {
    if (!bills || !payments) return null;

    const today = startOfDay(new Date());

    const allBillStatuses = bills.filter(b => !b.archived).map(bill => ({
      bill,
      ...getBillCycleStatus(bill, payments, today)
    }));

    const sortData = (data: any[]) => {
      if (!sortConfig) return data;
      return [...data].sort((a, b) => {
        let valA, valB;
        switch (sortConfig.key) {
          case 'name':
            valA = a.bill.name.toLowerCase();
            valB = b.bill.name.toLowerCase();
            break;
          case 'category':
            valA = a.bill.category.toLowerCase();
            valB = b.bill.category.toLowerCase();
            break;
          case 'date':
            valA = (a.nextCycle?.dueDate ?? a.dueDate).getTime();
            valB = (b.nextCycle?.dueDate ?? b.dueDate).getTime();
            break;
          case 'amount':
            valA = Number(a.nextCycle?.amount ?? a.amount);
            valB = Number(b.nextCycle?.amount ?? b.amount);
            break;
          case 'status':
            valA = a.status;
            valB = b.status;
            break;
          default:
            return 0;
        }
        if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
        if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    };

    // Bills due every month, plus less-frequent ones whose occurrence
    // falls in this month.
    const monthlyBillStatuses = allBillStatuses.filter(item =>
      isEveryMonth(item.bill) ||
      (item.bill.frequency === "yearly" && item.bill.dueMonth === (today.getMonth() + 1)) ||
      (item.bill.frequency === "monthly" && getDueDateForMonth(item.bill, today) !== null)
    );

    // Everything not due every month: yearly and every-N-months bills.
    const annualBillStatuses = allBillStatuses.filter(item => !isEveryMonth(item.bill));

    // Current month: the cycle-status view above. Upcoming month: every bill
    // that falls due then, from its payment row if one exists else its schedule.
    const isFuture = monthOffset > 0;
    const monthItems: BillStatusItem[] = isFuture
      ? getBillsForMonth(bills, payments, viewMonth)
      : monthlyBillStatuses;
    const totalDue = sumAmounts(monthItems.map(item => (isFuture ? item.amount : item.bill.defaultAmount)));
    const totalPaid = sumAmounts(
      monthItems.filter(item => item.status === "paid").map(item => item.amount)
    );
    const totalPending = sumAmounts(
      monthItems.filter(item => item.status !== "paid").map(item => (isFuture ? item.amount : item.bill.defaultAmount))
    );
    const overdueCount = monthlyBillStatuses.filter(item => item.status === "overdue").length;

    // Default sorts then apply user sort
    const statusPriority: Record<BillStatusItem["status"], number> = { overdue: 0, pending: 1, paid: 2 };
    monthItems.sort((a, b) => {
      const priorityDiff = statusPriority[a.status] - statusPriority[b.status];
      if (priorityDiff !== 0) return priorityDiff;
      return (a.nextCycle?.dueDate ?? a.dueDate).getTime() - (b.nextCycle?.dueDate ?? b.dueDate).getTime();
    });
    annualBillStatuses.sort((a, b) => {
      const aDate = (a.nextCycle?.dueDate ?? a.dueDate).getTime();
      const bDate = (b.nextCycle?.dueDate ?? b.dueDate).getTime();
      return aDate - bDate;
    });

    const overdueBills = allBillStatuses.filter(item => item.status === "overdue");

    return {
      monthlyBillStatuses: sortData(monthItems) as BillStatusItem[],
      annualBillStatuses: isFuture ? [] : (sortData(annualBillStatuses) as BillStatusItem[]),
      totalDue,
      totalPaid,
      totalPending,
      overdueCount,
      overdueBills,
    };
  }, [bills, payments, sortConfig, monthOffset, viewMonth]);

  // Re-show banner whenever a new bill becomes overdue
  useEffect(() => {
    if ((processedData?.overdueCount ?? 0) > 0) {
      setBannerDismissed(false);
    }
  }, [processedData?.overdueCount]);

  if (billsLoading || paymentsLoading) {
    return (
      <Layout>
        <div className="space-y-6">
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-96 w-full rounded-2xl" />
        </div>
      </Layout>
    );
  }

  if (!processedData) return null;

  // Derive unique categories from all bills for the filter
  const allCategories = Array.from(new Set((bills ?? []).filter(b => !b.archived).map(b => b.category))).sort();

  const applyFilters = (items: typeof processedData.monthlyBillStatuses) =>
    items.filter(item => {
      const matchesSearch = !searchQuery ||
        item.bill.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.bill.category.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === "all" || item.status === statusFilter;
      const matchesCategory = categoryFilter === "all" || item.bill.category === categoryFilter;
      return matchesSearch && matchesStatus && matchesCategory;
    });

  const filteredMonthly = applyFilters(processedData.monthlyBillStatuses);
  const filteredAnnual = applyFilters(processedData.annualBillStatuses);
  // Pinned to the table header's right edge: the "Current month" link grows
  // leftward, so the arrows stay put as the title and link change.
  const monthNav = (
    <div className="flex items-center gap-1">
      {monthOffset > 0 && (
        <button
          onClick={() => setMonthOffset(0)}
          className="mr-2 text-xs text-primary hover:underline coarse:min-h-11 coarse:px-2"
          data-testid="button-current-month"
        >
          Current month
        </button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="Previous month"
        data-testid="button-prev-month"
        disabled={monthOffset === 0}
        onClick={() => setMonthOffset(o => Math.max(0, o - 1))}
        className="h-8 w-8 coarse:h-11 coarse:w-11 no-default-hover-elevate"
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Next month"
        data-testid="button-next-month"
        disabled={monthOffset >= MAX_MONTHS_AHEAD}
        onClick={() => setMonthOffset(o => Math.min(MAX_MONTHS_AHEAD, o + 1))}
        className="h-8 w-8 coarse:h-11 coarse:w-11 no-default-hover-elevate"
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
  const monthTitle = `${format(viewMonth, isSameYear(viewMonth, new Date()) ? "MMMM" : "MMMM yyyy")} Bills`;

  const hasActiveFilters = searchQuery || statusFilter !== "all" || categoryFilter !== "all";

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-8"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground">Dashboard</h1>
            <p className="text-muted-foreground">Overview of your bills for {format(viewMonth, 'MMMM yyyy')}</p>
          </div>
          <div className="flex items-center gap-2">
            <ImportBillsDialog />
            <CreateBillDialog />
          </div>
        </div>

        {/* Overdue notification banner — real or demo */}
        {(processedData.overdueCount > 0 || demoOverdue) && !bannerDismissed && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 px-5 py-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-rose-500/15 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4 text-rose-500" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-4">
                  <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                    {demoOverdue && processedData.overdueCount === 0
                      ? "1 bill is overdue (demo)"
                      : processedData.overdueCount === 1
                      ? "1 bill is overdue"
                      : `${processedData.overdueCount} bills are overdue`}
                  </p>
                  <button
                    onClick={() => { setBannerDismissed(true); setDemoOverdue(false); }}
                    className="text-rose-600 hover:text-rose-800 dark:text-rose-300 dark:hover:text-rose-200 transition-colors shrink-0 p-2 -m-2"
                    aria-label="Dismiss"
                    data-testid="button-dismiss-overdue-banner"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5 mb-3">
                  These payments are past their due date. Mark them as paid to keep your records up to date.
                </p>
                <div className="flex flex-wrap gap-2">
                  {demoOverdue && processedData.overdueCount === 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                      <CreditCard className="w-3 h-3" />
                      Pay Demo Bill · $99.00
                    </span>
                  )}
                  {processedData.overdueBills.map((item) => (
                    <button
                      key={item.bill.id}
                      onClick={() => openDialog(item.bill, item.dueDate, item.paymentId)}
                      data-testid={`button-pay-overdue-${item.bill.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 coarse:min-h-11 text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-400 border border-rose-500/30 transition-colors"
                    >
                      <CreditCard className="w-3 h-3" />
                      Pay {item.bill.name}
                      <span>· {formatCurrency(Number(item.amount))}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        <StatsCards
          totalDue={processedData.totalDue}
          totalPaid={processedData.totalPaid}
          totalPending={processedData.totalPending}
          monthLabel={format(viewMonth, "MMMM yyyy")}
          monthName={format(viewMonth, "MMMM")}
          isProjection={monthOffset > 0}
          overdueCount={monthOffset > 0 ? 0 : processedData.overdueCount}
        />

        {/* Search & Filter Bar */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
            <Input
              ref={searchRef}
              type="search"
              aria-label="Search bills"
              placeholder="Search bills…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-9 pr-11 rounded-xl bg-card border-border h-11 sm:h-10"
              data-testid="input-search-bills"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex gap-2 flex-wrap" role="group" aria-label="Filter by status">
            {(["all", "pending", "paid", "overdue"] as const).map(s => (
              <button
                key={s}
                type="button"
                aria-pressed={statusFilter === s}
                onClick={() => setStatusFilter(s)}
                data-testid={`filter-status-${s}`}
                className={`px-4 h-11 sm:h-10 rounded-xl text-sm font-medium border transition-all ${
                  statusFilter === s
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-card text-muted-foreground border-border hover:border-primary/40 hover:text-foreground"
                }`}
              >
                {s === "all" ? "All" : s === "pending" ? "Unpaid" : s === "paid" ? "Paid" : "Overdue"}
              </button>
            ))}
          </div>

          {allCategories.length > 0 && (
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              data-testid="select-category-filter"
              className="h-11 sm:h-10 px-3 rounded-xl text-sm border border-input bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 cursor-pointer"
            >
              <option value="all">All Categories</option>
              {allCategories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          )}
        </div>

        {hasActiveFilters && (
          <div className="flex items-center gap-2 -mt-4">
            <span className="text-xs text-muted-foreground">
              {filteredMonthly.length + filteredAnnual.length} result{filteredMonthly.length + filteredAnnual.length !== 1 ? "s" : ""}
            </span>
            <button
              onClick={() => { setSearchQuery(""); setStatusFilter("all"); setCategoryFilter("all"); }}
              className="text-xs text-primary hover:underline"
            >
              Clear filters
            </button>
          </div>
        )}

        {/* Empty state when no bills exist at all */}
        {bills?.filter(b => !b.archived).length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-20 h-20 rounded-3xl bg-primary/10 flex items-center justify-center mb-6">
              <CreditCard className="w-10 h-10 text-primary" />
            </div>
            <h2 className="text-2xl font-display font-bold text-foreground mb-2">No bills yet</h2>
            <p className="text-muted-foreground max-w-sm mb-8">
              Add your first recurring bill to start tracking your payments and budget.
            </p>
            <div className="flex flex-col sm:flex-row items-center gap-4">
              <CreateBillDialog />
              <p className="text-xs text-muted-foreground">
                Press <kbd className="px-1.5 py-0.5 rounded bg-muted border border-border text-xs font-mono">N</kbd> anytime to add a bill
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            <BillTable
              items={filteredMonthly}
              title={monthTitle}
              headerExtra={monthNav}
              readOnly={monthOffset > 0}
              monthsAhead={monthOffset}
              sortConfig={sortConfig}
              onSort={handleSort}
              onSortChange={setSortConfig}
              emptyMessage={hasActiveFilters ? "No bills match these filters" : "No bills due this month"}
              onShowHistory={setHistoryBill}
              onDeleteBill={(id) => deleteBill.mutate(id)}
              onMarkPaid={openDialog}
              onRevertPayment={(id) => revertMutation.mutate(id)}
              revertPending={revertMutation.isPending}
            />
            {monthOffset === 0 && <BillTable
              items={filteredAnnual}
              title="Annual & Periodic Bills"
              emptyMessage={hasActiveFilters ? "No bills match these filters" : "No annual or periodic bills"}
              sortConfig={sortConfig}
              onSort={handleSort}
              onSortChange={setSortConfig}
              onShowHistory={setHistoryBill}
              onDeleteBill={(id) => deleteBill.mutate(id)}
              onMarkPaid={openDialog}
              onRevertPayment={(id) => revertMutation.mutate(id)}
              revertPending={revertMutation.isPending}
            />}
          </div>
        )}
      </motion.div>
      {/* Floating test panel — dev only, stripped from production builds by Vite's import.meta.env.DEV dead-code elimination */}
      {import.meta.env.DEV && (
        <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2">
          {demoOpen && (
            <div className="bg-card border border-border rounded-2xl shadow-2xl p-4 w-72 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <FlaskConical className="w-3.5 h-3.5" /> Feature Demo
              </p>

              <div className="space-y-1.5">
                <p className="text-xs font-medium text-foreground">Overdue Banner</p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 h-8 text-xs border-rose-300 text-rose-600 hover:bg-rose-50"
                    onClick={() => { setDemoOverdue(true); setBannerDismissed(false); }}
                  >
                    Show Banner
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 h-8 text-xs"
                    onClick={() => { setDemoOverdue(false); setBannerDismissed(false); }}
                  >
                    Hide
                  </Button>
                </div>
              </div>

              <div className="border-t border-border pt-3 space-y-1.5">
                <p className="text-xs font-medium text-foreground">Browser Notifications</p>
                {notifPermission !== "granted" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full h-8 text-xs gap-1.5"
                    onClick={async () => {
                      const r = await requestNotificationPermission();
                      setNotifPermission(r);
                    }}
                  >
                    <Bell className="w-3 h-3" /> Enable Notifications
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/5"
                    onClick={() => sendTestNotification()}
                  >
                    <Bell className="w-3 h-3" /> Send Test Notification
                  </Button>
                )}
                <p className="text-[10px] text-muted-foreground">
                  {notifPermission === "granted"
                    ? "Notifications enabled. Click above to fire a test."
                    : notifPermission === "denied"
                    ? "Blocked in browser settings — allow and reload."
                    : "Permission not yet requested."}
                </p>
              </div>
            </div>
          )}
          <button
            onClick={() => setDemoOpen((o) => !o)}
            className="w-12 h-12 rounded-2xl bg-foreground text-background shadow-xl flex items-center justify-center hover:opacity-80 transition-all hover:scale-105 active:scale-95"
            title="Test Features"
            data-testid="button-demo-toggle"
          >
            <FlaskConical className="w-5 h-5" />
          </button>
        </div>
      )}

      <MarkPaidDialog />
      <BillHistorySheet
        bill={historyBill}
        payments={payments ?? []}
        open={historyBill !== null}
        onClose={() => setHistoryBill(null)}
      />
    </Layout>
  );
}
