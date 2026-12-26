import { useEffect, useState } from "react";
import { format, startOfDay } from "date-fns";
import { FileArrowUp, MoonStars, Plus } from "@phosphor-icons/react";
import type { Bill } from "@shared/schema";
import { BillHistorySheet } from "@/components/bill-history-sheet";
import { useCreateBillStore } from "@/components/create-bill-dialog";
import { useMarkPaidDialog } from "@/components/mark-paid-dialog";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DialogTitle } from "@/components/ui/dialog";
import { useBills } from "@/hooks/use-bills";
import { usePayments } from "@/hooks/use-payments";
import { useThemeSwitch } from "@/hooks/use-theme-switch";
import { getCategoryIcon } from "@/lib/category-icons";
import { formatCurrency } from "@/lib/utils";
import { buildRows } from "@/lib/year-model";

interface CommandMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: () => void;
}

export function CommandMenu({ open, onOpenChange, onImport }: CommandMenuProps) {
  const { data: bills = [] } = useBills();
  const { data: payments = [] } = usePayments();
  const openPay = useMarkPaidDialog((s) => s.openDialog);
  const openAddBill = useCreateBillStore((s) => s.openDialog);
  const { toggle } = useThemeSwitch();
  const [billId, setBillId] = useState<number | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onOpenChange]);

  const payable = buildRows(bills, payments, startOfDay(new Date())).filter((row) => row.payable);
  const active = bills.filter((b) => !b.archived);
  const run = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };

  return (
    <>
      <CommandDialog open={open} onOpenChange={onOpenChange}>
        <DialogTitle className="sr-only">Find a bill or action</DialogTitle>
        <CommandInput placeholder="Pay, find a bill, add…" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          {payable.length > 0 && (
            <CommandGroup heading="Pay">
              {payable.map((row) => (
                <CommandItem
                  key={row.key}
                  value={`pay ${row.bill.name} ${row.key}`}
                  onSelect={run(() => openPay(row.bill, row.dueDate, row.paymentId))}
                >
                  <span className="truncate">Pay {row.bill.name}</span>
                  <span className="ml-auto whitespace-nowrap font-mono text-xs text-muted-foreground">
                    {format(row.dueDate, "MMM d")} · {formatCurrency(row.amount)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading="Bills">
            {active.map((bill: Bill) => {
              const CategoryIcon = getCategoryIcon(bill.category);
              return (
                <CommandItem key={bill.id} value={`bill ${bill.name} ${bill.category} ${bill.id}`} onSelect={run(() => setBillId(bill.id))}>
                  <CategoryIcon className="mr-2 text-muted-foreground" />
                  <span className="truncate">{bill.name}</span>
                </CommandItem>
              );
            })}
          </CommandGroup>
          <CommandGroup heading="Actions">
            <CommandItem onSelect={run(openAddBill)}><Plus className="mr-2" />Add bill</CommandItem>
            <CommandItem onSelect={run(onImport)}><FileArrowUp className="mr-2" />Import CSV</CommandItem>
            <CommandItem onSelect={run(toggle)}><MoonStars className="mr-2" />Toggle theme</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>

      <BillHistorySheet
        bill={bills.find((b) => b.id === billId) ?? null}
        payments={payments}
        open={billId !== null}
        onClose={() => setBillId(null)}
      />
    </>
  );
}
