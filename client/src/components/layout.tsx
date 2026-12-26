import { useState } from "react";
import { AppHeader } from "./app-header";
import { CommandMenu } from "@/components/command-menu";
import { ImportBillsDialog } from "@/components/import-bills-dialog";
import { CreateBillDialog, useCreateBillStore } from "@/components/create-bill-dialog";
import { MarkPaidDialog } from "@/components/mark-paid-dialog";
import { useKeyboardShortcuts } from "@/hooks/use-keyboard-shortcuts";

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const openAddBill = useCreateBillStore(s => s.openDialog);
  const [finding, setFinding] = useState(false);
  const [importing, setImporting] = useState(false);
  useKeyboardShortcuts({ onOpenAddBill: openAddBill, onFocusSearch: () => setFinding(true) });

  return (
    <div className="flex min-h-screen w-full flex-col bg-background font-sans text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <AppHeader onFind={() => setFinding(true)} onImport={() => setImporting(true)} />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">{children}</div>
      </main>
      <CreateBillDialog />
      <MarkPaidDialog />
      <CommandMenu open={finding} onOpenChange={setFinding} onImport={() => setImporting(true)} />
      <ImportBillsDialog open={importing} onOpenChange={setImporting} />
    </div>
  );
}
