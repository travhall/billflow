import type { UseFormReturn } from "react-hook-form";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Bell } from "@phosphor-icons/react";
import { format } from "date-fns";
import { requestNotificationPermission, type NotificationPermission } from "@/lib/notifications";
import { useToast } from "@/hooks/use-toast";
import { formatCurrency } from "@/lib/utils";
import { useBills } from "@/hooks/use-bills";
import { useMemo } from "react";

interface BillFormFieldsProps {
  form: UseFormReturn<any>;
  notifPermission: NotificationPermission;
  onNotifPermissionChange: (p: NotificationPermission) => void;
  currentPaidPayment?: { id: number; amount: string; dueDate: Date } | null;
  correctPaidPayment?: boolean;
  onCorrectPaidPaymentChange?: (checked: boolean) => void;
}

/**
 * Clears interval fields that don't apply to the chosen frequency, so a
 * bill switched from "every 6 months" to yearly (or back) doesn't carry a
 * stale interval the schedule logic would misread.
 */
export function normalizeScheduleFields<T extends { frequency: string; intervalMonths?: number | null; intervalYears?: number | null }>(values: T): T {
  if (values.frequency === "yearly") return { ...values, intervalMonths: null };
  return { ...values, intervalYears: null };
}

export function BillFormFields({
  form,
  notifPermission,
  onNotifPermissionChange,
  currentPaidPayment,
  correctPaidPayment,
  onCorrectPaidPaymentChange,
}: BillFormFieldsProps) {
  const frequency = form.watch("frequency");
  const intervalYears = form.watch("intervalYears");
  const intervalMonths = form.watch("intervalMonths");
  const isMultiMonth = frequency === "monthly" && intervalMonths > 1;
  const isVariable = form.watch("isVariable");
  const watchedAmount = form.watch("defaultAmount");
  const { toast } = useToast();
  // Suggest categories already in use so "Subscription" vs "Subscriptions" doesn't fork the analytics.
  const { data: existingBills } = useBills();
  const categoryOptions = useMemo(
    () => Array.from(new Set((existingBills ?? []).map((b) => b.category.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [existingBills]
  );

  async function enableReminders() {
    const result = await requestNotificationPermission();
    onNotifPermissionChange(result);
    if (result === "granted" && !form.getValues("reminderDays")) {
      form.setValue("reminderDays", 3);
    }
    if (result === "denied") {
      toast({ title: "Notifications blocked", description: "Enable notifications in your browser settings.", variant: "destructive" });
    }
  }

  const dueMonthField = (label: string) => (
    <FormField control={form.control} name="dueMonth" render={({ field }) => (
      <FormItem>
        <FormLabel>{label}</FormLabel>
        <Select onValueChange={(val) => field.onChange(parseInt(val))} value={field.value?.toString() ?? ""}>
          <FormControl><SelectTrigger><SelectValue placeholder="Select month" /></SelectTrigger></FormControl>
          <SelectContent>
            {Array.from({ length: 12 }, (_, i) => (
              <SelectItem key={i + 1} value={(i + 1).toString()}>
                {new Date(0, i).toLocaleString('default', { month: 'long' })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FormMessage />
      </FormItem>
    )} />
  );

  return (
    <>
      <FormField control={form.control} name="name" render={({ field }) => (
        <FormItem>
          <FormLabel>Bill Name</FormLabel>
          <FormControl><Input placeholder="e.g. Netflix, Rent" {...field} /></FormControl>
          <FormMessage />
        </FormItem>
      )} />

      <div className="grid grid-cols-2 gap-4">
        <FormField control={form.control} name="category" render={({ field }) => (
          <FormItem>
            <FormLabel>Category</FormLabel>
            <FormControl><Input placeholder="e.g. Utilities" list="bill-category-options" autoComplete="off" {...field} /></FormControl>
            <datalist id="bill-category-options">
              {categoryOptions.map((c) => <option key={c} value={c} />)}
            </datalist>
            <FormMessage />
          </FormItem>
        )} />
        <FormField control={form.control} name="defaultAmount" render={({ field }) => (
          <FormItem>
            <FormLabel>Default Amount ($)</FormLabel>
            <FormControl><Input type="number" step="0.01" placeholder="0.00" {...field} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
      </div>

      {currentPaidPayment && !isVariable && Number(watchedAmount) !== Number(currentPaidPayment.amount) && (
        <div className="flex items-start gap-3 rounded-xl border border-border p-4 bg-muted/30">
          <Checkbox
            checked={correctPaidPayment ?? false}
            onCheckedChange={(checked) => onCorrectPaidPaymentChange?.(checked === true)}
          />
          <div className="space-y-0.5">
            <div className="text-sm font-medium text-foreground">
              Also correct the amount already paid this cycle
            </div>
            <div className="text-xs text-muted-foreground">
              {formatCurrency(Number(currentPaidPayment.amount))} → {formatCurrency(Number(watchedAmount) || 0)}
              {" "}({format(currentPaidPayment.dueDate, "MMM d, yyyy")})
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <FormField control={form.control} name="frequency" render={({ field }) => (
          <FormItem>
            <FormLabel>Frequency</FormLabel>
            <Select onValueChange={field.onChange} defaultValue={field.value}>
              <FormControl><SelectTrigger><SelectValue placeholder="Select frequency" /></SelectTrigger></FormControl>
              <SelectContent>
                <SelectItem value="monthly">Monthly</SelectItem>
                <SelectItem value="yearly">Yearly</SelectItem>
              </SelectContent>
            </Select>
            <FormMessage />
          </FormItem>
        )} />
        <FormField control={form.control} name="dueDay" render={({ field }) => (
          <FormItem>
            <FormLabel>Due Day</FormLabel>
            <FormControl><Input type="number" min={1} max={31} {...field} onChange={e => field.onChange(parseInt(e.target.value))} /></FormControl>
            <FormMessage />
          </FormItem>
        )} />
      </div>

      {frequency === "monthly" && (
        <div className="grid grid-cols-2 gap-4">
          <FormField control={form.control} name="intervalMonths" render={({ field }) => (
            <FormItem>
              <FormLabel>Every N Months</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  min={1}
                  placeholder="1"
                  value={field.value ?? ""}
                  onChange={(e) => {
                    const value = e.target.value === "" ? null : parseInt(e.target.value);
                    field.onChange(value);
                    // A multi-month bill needs a first due month; start from this month.
                    if (value && value > 1) {
                      const now = new Date();
                      if (!form.getValues("dueMonth")) form.setValue("dueMonth", now.getMonth() + 1);
                      if (!form.getValues("anchorYear")) form.setValue("anchorYear", now.getFullYear());
                    }
                  }}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
      )}

      {isMultiMonth && (
        <div className="grid grid-cols-2 gap-4">
          {dueMonthField("First Due Month")}
          <FormField control={form.control} name="anchorYear" render={({ field }) => (
            <FormItem>
              <FormLabel>First Due Year</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  placeholder={new Date().getFullYear().toString()}
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value === "" ? null : parseInt(e.target.value))}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )} />
        </div>
      )}

      {frequency === "yearly" && dueMonthField("Due Month")}

      {frequency === "yearly" && (
        <div className="grid grid-cols-2 gap-4">
          <FormField control={form.control} name="intervalYears" render={({ field }) => (
            <FormItem>
              <FormLabel>Every N Years</FormLabel>
              <FormControl>
                <Input
                  type="number"
                  min={1}
                  placeholder="1"
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value === "" ? null : parseInt(e.target.value))}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )} />
          {intervalYears > 1 && (
            <FormField control={form.control} name="anchorYear" render={({ field }) => (
              <FormItem>
                <FormLabel>Starting Year</FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    placeholder={new Date().getFullYear().toString()}
                    value={field.value ?? ""}
                    onChange={(e) => field.onChange(e.target.value === "" ? null : parseInt(e.target.value))}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )} />
          )}
        </div>
      )}

      <FormField control={form.control} name="isAutoPay" render={({ field }) => (
        <FormItem className="flex flex-row items-center justify-between rounded-xl border border-border p-4 bg-muted/30">
          <div className="space-y-0.5">
            <FormLabel className="text-base">Auto Pay</FormLabel>
            <div className="text-xs text-muted-foreground">Automatically reset cycle when due date passes</div>
          </div>
          <FormControl><Checkbox checked={field.value} onCheckedChange={field.onChange} /></FormControl>
        </FormItem>
      )} />

      <FormField control={form.control} name="isVariable" render={({ field }) => (
        <FormItem className="flex flex-row items-center justify-between rounded-xl border border-border p-4 bg-muted/30">
          <div className="space-y-0.5">
            <FormLabel className="text-base">Variable Amount</FormLabel>
            <div className="text-xs text-muted-foreground">Does the amount change each bill?</div>
          </div>
          <FormControl><Checkbox checked={field.value} onCheckedChange={field.onChange} /></FormControl>
        </FormItem>
      )} />

      <div className="rounded-xl border border-border p-4 space-y-3 bg-muted/30">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm font-medium text-foreground">Payment Reminder</span>
          </div>
          {notifPermission !== "granted" && (
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={enableReminders}>
              <Bell className="w-3 h-3" /> Enable
            </Button>
          )}
        </div>
        {notifPermission === "granted" ? (
          <FormField control={form.control} name="reminderDays" render={({ field }) => (
            <FormItem>
              <Select
                onValueChange={(val) => field.onChange(val === "none" ? null : parseInt(val))}
                value={field.value === null || field.value === undefined ? "none" : String(field.value)}
              >
                <FormControl><SelectTrigger className="h-9 text-sm"><SelectValue placeholder="No reminder" /></SelectTrigger></FormControl>
                <SelectContent>
                  <SelectItem value="none">No reminder</SelectItem>
                  <SelectItem value="0">On the due date</SelectItem>
                  <SelectItem value="1">1 day before</SelectItem>
                  <SelectItem value="3">3 days before</SelectItem>
                  <SelectItem value="5">5 days before</SelectItem>
                  <SelectItem value="7">1 week before</SelectItem>
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )} />
        ) : (
          <p className="text-xs text-muted-foreground">
            {notifPermission === "denied"
              ? "Notifications are blocked. Allow them in your browser settings."
              : "Get notified before bills are due. Click Enable to allow notifications."}
          </p>
        )}
      </div>
    </>
  );
}
