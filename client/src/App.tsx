import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import NotFound from "@/pages/not-found";
import { Layout } from "@/components/layout";
import { InstallPrompt } from "@/components/install-prompt";
import { ErrorBoundary } from "@/components/error-boundary";
import { lazy, Suspense, useEffect } from "react";
import { MotionConfig } from "framer-motion";
import { checkAndSendReminders, checkBudgetOverages } from "@/lib/notifications";
import type { Bill, Payment, CategoryBudget } from "@shared/schema";

const pages = {
  summary: () => import("@/pages/summary"),
  year: () => import("@/pages/year"),
  history: () => import("@/pages/history"),
  analytics: () => import("@/pages/analytics"),
};
const Summary = lazy(pages.summary);
const History = lazy(pages.history);
const Year = lazy(pages.year);
const Analytics = lazy(pages.analytics);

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

// The layout sits outside the routes so the header stays put between pages.
function Router() {
  return (
    <Layout>
      <Suspense fallback={<div className="p-8 text-center text-muted-foreground">Loading…</div>}>
        <Switch>
          <Route path="/" component={Summary} />
          <Route path="/year" component={Year} />
          <Route path="/history" component={History} />
          <Route path="/upcoming">{() => <Redirect to="/year" replace />}</Route>
          <Route path="/calendar">{() => <Redirect to="/year" replace />}</Route>
          <Route path="/analytics" component={Analytics} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </Layout>
  );
}

function App() {
  // Fetch the other pages' code once idle, so switching tabs doesn't flash "Loading".
  useEffect(() => {
    const timer = setTimeout(() => Object.values(pages).forEach(load => void load()), 1000);
    return () => clearTimeout(timer);
  }, []);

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
