import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import NotFound from "@/pages/not-found";
import { InstallPrompt } from "@/components/install-prompt";
import { ErrorBoundary } from "@/components/error-boundary";
import { lazy, Suspense, useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { checkAndSendReminders, checkBudgetOverages } from "@/lib/notifications";
import type { Bill, Payment, CategoryBudget } from "@shared/schema";

const Summary = lazy(() => import("@/pages/summary"));
const History = lazy(() => import("@/pages/history"));
const Upcoming = lazy(() => import("@/pages/upcoming"));
const Year = lazy(() => import("@/pages/year"));
const Analytics = lazy(() => import("@/pages/analytics"));
const CalendarPage = lazy(() => import("@/pages/calendar"));

function NotificationRunner() {
  const { data: bills } = useQuery<Bill[]>({ queryKey: ["/api/bills"] });
  const { data: payments } = useQuery<Payment[]>({ queryKey: ["/api/payments"] });
  const { data: budgets } = useQuery<CategoryBudget[]>({ queryKey: ["/api/budgets"] });

  useEffect(() => {
    if (bills && payments) {
      checkAndSendReminders(bills, payments);
    }
    if (bills && payments && budgets) {
      checkBudgetOverages(payments, bills, budgets);
    }
  }, [bills, payments, budgets]);

  return null;
}

function Router() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-muted-foreground">Loading…</div>}>
      <Switch>
        <Route path="/" component={Summary} />
        <Route path="/year" component={Year} />
        <Route path="/history" component={History} />
        <Route path="/upcoming" component={Upcoming} />
        <Route path="/calendar" component={CalendarPage} />
        <Route path="/analytics" component={Analytics} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="light" storageKey="billflow-theme">
        <TooltipProvider>
          <NotificationRunner />
          <MotionConfig reducedMotion="user">
            <ErrorBoundary>
              <Router />
            </ErrorBoundary>
          </MotionConfig>
          <Toaster />
          <InstallPrompt />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
