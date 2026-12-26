import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { clsx } from "clsx";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { useCreateBillStore } from "@/components/create-bill-dialog";
import { MoreMenu } from "@/components/more-menu";

const TABS = [
  { href: "/", label: "Summary", queries: ["/api/bills", "/api/payments"] },
  { href: "/year", label: "Year", queries: ["/api/bills", "/api/payments"] },
  { href: "/history", label: "History", queries: ["/api/payments"] },
  { href: "/analytics", label: "Analytics", queries: ["/api/bills", "/api/payments"] },
];

/** One row at every width: tabs never scroll, the wordmark and labels give way first. */
export function AppHeader({ onFind, onImport }: { onFind: () => void; onImport: () => void }) {
  const [location] = useLocation();
  const queryClient = useQueryClient();
  const openAddBill = useCreateBillStore(s => s.openDialog);

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card">
      <div className="mx-auto flex h-12 max-w-7xl items-center gap-2 px-2 min-[520px]:px-4 md:px-6">
        <span className="hidden min-[720px]:block mr-4 font-display font-bold tracking-tight">BillFlow</span>
        <nav aria-label="Main" className="flex h-full min-w-0 items-stretch">
          {TABS.map(tab => {
            const active = location === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                onMouseEnter={() => tab.queries.forEach(q => queryClient.prefetchQuery({ queryKey: [q] }))}
                className={clsx(
                  // One weight for every tab: bolding the active one shifts its neighbors.
                  "flex items-center border-b-2 px-1.5 text-[13px] font-semibold min-[520px]:px-3 min-[520px]:text-sm",
                  active
                    ? "border-brand text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={onFind}
            aria-label="Find"
            className="hidden h-9 w-9 gap-1.5 px-0 coarse:h-11 coarse:w-11 min-[520px]:inline-flex min-[720px]:w-auto min-[720px]:px-2.5 coarse:min-[720px]:w-auto"
          >
            <MagnifyingGlass className="h-4 w-4" />
            <span className="hidden min-[720px]:inline">Find</span>
            <kbd className="hidden rounded border border-border px-1 font-mono text-[10px] text-muted-foreground min-[720px]:inline">⌘K</kbd>
          </Button>
          <div className="hidden min-[520px]:block">
            <ThemeToggle />
          </div>
          <MoreMenu onFind={onFind} onImport={onImport} />
          <Button
            size="sm"
            onClick={openAddBill}
            aria-label="Add bill"
            className="h-9 w-9 gap-1.5 px-0 coarse:h-11 coarse:w-11 min-[720px]:w-auto min-[720px]:px-3 coarse:min-[720px]:w-auto"
            data-testid="button-add-bill"
          >
            <Plus className="h-4 w-4" weight="bold" />
            <span className="hidden min-[720px]:inline">Add bill</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
