# Summary and Year Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the dashboard, upcoming and calendar pages with a Summary view and a Year view in the Signal theme.

**Architecture:** One pure module, `client/src/lib/year-model.ts`, turns bills and payments into month rows; both views only render it. A top header replaces the sidebar, and the app-wide dialogs move into `Layout`. No server or schema changes.

**Tech Stack:** React 19, wouter, TanStack Query, shadcn/ui (sheet, popover, drawer, command, dropdown-menu), Tailwind 3, date-fns 4, Vitest, new dependency `@phosphor-icons/react`.

**Spec:** `docs/superpowers/specs/2026-12-25-summary-year-redesign-design.md`. Visual reference: `mockups/summary.html` and `mockups/matrix.html` (local only, git-ignored; serve with the `mockups` launch config).

## Global Constraints

- The database behind `.env` holds real data. Never test a write against it: before any step that pays, adds, edits or archives, set `DATABASE_URL` to a Neon branch or local copy that the owner has approved.
- No schema or server changes.
- Sum money with `sumAmounts` from `@/lib/money`. Never add `Number()` values with `+`.
- Payment dates arrive from `usePayments()` already pinned by `normalizePaymentDates`; read them with `parseISO`. Never slice `toISOString()`.
- Lime (`primary`) is a fill or outline, never text. Lime-colored text uses `mark`.
- Status amber (`due`) means overdue only, and always appears with the word "Overdue".
- Cards: 12px radius, 1px border, no shadow, never nested.
- Fonts: Spline Sans (text), Spline Sans Mono (amounts).
- Header is one row at every width; all four tabs visible at 360px without scrolling.
- Do not copy code from `mockups/`; its dates and state rules are throwaway.
- Commit messages: imperative, capitalized sentences. Do not push or merge without the owner: `main` may deploy to Render.

## Review Focus

1. A bill with two payments in one month: both listed, both counted (Task 2).
2. An unpaid payment older than the window: still shown under the current month (Task 2).
3. A free-text category with no icon: fallback icon, no crash (Task 1).
4. No pay schedule, or monthly day 31 in February: no markers, or one on the 28th (Task 2).
5. Amount changed while paying, then Undo: the old amount comes back (Task 6).

---

### Task 0: Clean starting point

- [ ] **Step 1:** Show the owner `git diff --stat` and get a yes to commit the existing client changes.
- [ ] **Step 2:** Run `pnpm check && pnpm test`. Expected: both pass. If not, report before committing.
- [ ] **Step 3:** Commit those files (the modified `client/src` files and `client/src/lib/status-style.ts`; not `.tsp/`), then `git switch -c redesign/summary-year`.
- [ ] **Step 4:** Commit `docs/superpowers/`.

### Task 1: Signal theme, fonts and icons

**Files:** Modify `client/src/index.css`, `tailwind.config.ts`, `client/index.html`, `vite.config.ts`, `client/src/lib/status-style.ts`. Create `client/src/lib/category-icons.ts` and `.test.ts`.

**Produces:** Tailwind colors `mark`, `sel`, `now`, `paid`, `due`, `brand`; `getCategoryIcon(category: string): Icon`.

- [ ] **Step 1:** Write `category-icons.test.ts`:

```ts
it("maps a known category and falls back for anything else", () => {
  expect(getCategoryIcon("Housing")).toBe(House);
  expect(getCategoryIcon("Something I typed")).toBe(Receipt);
  expect(getCategoryIcon("")).toBe(Receipt);
});
```

- [ ] **Step 2:** `pnpm add @phosphor-icons/react`, run `pnpm test`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the map: Housing House, Insurance ShieldCheck, Education GraduationCap, Internet WifiHigh, Utilities Lightning, Gas Flame, Charity Heart, Subscriptions ArrowsClockwise, Phone DeviceMobile, VPN LockKey; else Receipt. Run tests. Expected: PASS.
- [ ] **Step 4:** Set the HSL variables, light in `:root` and dark in `.dark`:

| Variables | Light | Dark |
|---|---|---|
| `--background` | 75 16.7% 95.3% | 222.9 14.3% 9.6% |
| `--card` | 0 0% 100% | 222 14.7% 13.3% |
| `--popover` | 0 0% 100% | 222.9 15.9% 17.3% |
| `--foreground`, `--card-foreground`, `--popover-foreground`, `--secondary-foreground`, `--accent-foreground` | 222 12.5% 15.7% | 220 15.3% 88.4% |
| `--muted-foreground` | 222.4 8.2% 40.6% | 220 10% 64.7% |
| `--border`, `--input` | 77.1 13.2% 89.6% | 224 13.8% 21.4% |
| `--muted`, `--secondary`, `--accent` (shadcn's hover) | 72 21.7% 95.5% | 222.9 15.2% 18% |
| `--primary` | 71.9 70.6% 72% | 75.7 52.5% 68.6% |
| `--primary-foreground` | 74 55.6% 10.6% | 76.7 40.9% 8.6% |
| `--brand`, `--ring` | 221.3 13.1% 23.9% | 75.7 52.5% 68.6% |
| `--mark` | 71.5 60.9% 25.1% | 75.7 52.5% 68.6% |
| `--sel` | 71.4 50.7% 57.1% | 75.2 31.4% 46.9% |
| `--now` | 71.5 61.9% 91.8% | 84 18.5% 15.9% |
| `--paid` | 219 9.8% 40% | 219.2 14.1% 63.9% |
| `--due` | 28.1 100% 30.6% | 32.4 100% 68% |

Add the five new names to `tailwind.config.ts` `colors`, following the pattern already there. Set `--font-body` and `--font-display` to Spline Sans, `--font-mono` to Spline Sans Mono, swap the Google Fonts link, and change `#7c3aed` to `#f4f5f1` in `client/index.html` and `vite.config.ts`.

- [ ] **Step 5:** Run `grep -rnE "text-primary\b|violet" client/src --include='*.tsx' --include='*.ts' --exclude-dir=ui`. Change every hit to `text-mark` (or `mark` tokens). Expected afterwards: no output.
- [ ] **Step 6:** `pnpm check && pnpm test`, commit "Switch to the Signal theme".

### Task 2: Month model

**Files:** Create `client/src/lib/year-model.ts`, `client/src/lib/year-model.test.ts`.

**Consumes:** `getBillsForMonth` (`@/lib/month-budget`), `isEveryMonth`, `getNextOccurrenceDueDate`, `getPaydaysInMonth` (`@shared/date-utils`), `sumAmounts`.

**Produces** (`month` is always `"yyyy-MM"`):

```ts
type RowState = "paid" | "overdue" | "dueSoon" | "toPay" | "expected";
type MonthRow = { key: string; bill: Bill; month: string; dueDate: Date; paidDate: Date | null;
  amount: string; paymentId?: number; projected: boolean; state: RowState; payable: boolean };
windowMonths(today: Date): string[]                       // 3 back, current, 8 ahead
buildRows(bills: Bill[], payments: Payment[], today: Date): MonthRow[]   // sorted by dueDate
monthSummary(rows: MonthRow[], month: string): { rows: MonthRow[]; total: number; paid: number;
  unpaid: number; yearly: number; variableDelta: number; headline: "left" | "expected" | "paid" }
comingUp(rows: MonthRow[], month: string, today: Date): MonthRow[]
withPaydays(rows: MonthRow[], paydays: Date[], from: Date):
  ({ kind: "payday"; date: Date } | { kind: "bill"; row: MonthRow })[]
yearlyAhead(bills: Bill[], payments: Payment[], today: Date): { bill: Bill; dueDate: Date; amount: string }[]
setAsidePerMonth(bills: Bill[]): number
```

Rules the tests pin: rows are every real payment (including archived bills' **paid** ones), plus `getBillsForMonth(...)` items with `projected: true` for the current and later window months. `buildRows` also keeps unpaid payments older than the window. State comes from `paidDate`/`status === "paid"` and the date, never from the stored `overdue` status. `payable` is: unpaid real row due by the end of next month, **or** a projected row in the current month (Mark as Paid creates its payment). `variableDelta` is paid amount minus `defaultAmount`, summed over paid variable bills.

- [ ] **Step 1:** Write tests with `today = new Date(2030, 5, 15)` and small `bill(overrides)` / `pay(overrides)` builders. One `it` per bullet, with these exact values:
  - `windowMonths(today)` has 12 entries, first `"2030-03"`, last `"2031-02"`.
  - State by due date of one unpaid payment: 06-14 overdue; 06-15 and 06-22 dueSoon; 06-23 and 07-31 toPay; 08-01 expected.
  - Monthly bill with no payments: rows 2030-06 to 2031-02, none earlier, all expected; June `payable` true, July false.
  - A real July payment is `payable`.
  - Every 3 months anchored May 2030, projecting from June: 2030-08, 2030-11, 2031-02 only.
  - `dueDay: 31`: the February 2031 row is on the 28th.
  - Archived bill: paid history kept, nothing projected, unpaid rows dropped.
  - Two payments of one bill in June: two rows, total is their sum.
  - Unpaid payment dated 2029-11-01: in `comingUp(rows, "2030-06", today)` with state overdue.
  - `monthSummary` of amounts `"0.10"` and `"0.20"`: `total` is `0.3`.
  - `headline`: any overdue, dueSoon or toPay gives `"left"`; only expected unpaid gives `"expected"`; nothing unpaid gives `"paid"`.
  - `comingUp` with today 2030-06-25: a 07-01 payment is included, a 07-15 one is not.
  - `withPaydays`: a payday on a bill's due date comes before it; paydays before `from` are dropped; no paydays gives bills only.
  - `getPaydaysInMonth({ type: "monthly", daysOfMonth: [31] }, 2031, 1)` gives the 28th.
  - An every-14-days schedule anchored 2030-06-07 gives June 7 and 21 as markers.
  - `setAsidePerMonth`: 600 every 6 months, 240 every 2 years and 120 yearly give `120`.
- [ ] **Step 2:** `pnpm test client/src/lib/year-model.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the signatures above.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5:** Commit "Add the rolling twelve-month model".

### Task 3: Top header and routes

**Files:** Create `client/src/components/app-header.tsx`. Modify `components/layout.tsx`, `App.tsx`. Delete `components/app-sidebar.tsx`.

**Consumes:** Task 1 tokens. **Produces:** `Layout({ children })` unchanged in signature, now owning `<CreateBillDialog />`, `<MarkPaidDialog />` and `useKeyboardShortcuts`.

- [ ] **Step 1:** Header: sticky 48px, tabs Summary `/`, Year `/year`, History `/history`, Analytics `/analytics` with `aria-current`; on the right theme toggle and Add bill. Below 720px Add is icon-only; below 520px tab padding tightens and the theme toggle is hidden (Task 7 moves it into the menu). Keep the "Skip to content" link. Carry over any query prefetch behavior from `app-sidebar.tsx`.
- [ ] **Step 2:** Routes: `/year` renders the Upcoming page for now; `/upcoming` and `/calendar` stay until Task 8.
- [ ] **Step 3:** Move the two dialogs out of the pages that mount them into `Layout`; remove their own trigger buttons.
- [ ] **Step 4:** Check in the Browser pane at 1280, 620 and 360px: one row, four tabs, `document.querySelector('header nav').scrollWidth <= clientWidth` at 360. `pnpm check`. Commit "Replace the sidebar with a top header".

### Task 4: Summary page

**Files:** Create `pages/summary.tsx`, `components/summary/month-strip.tsx`, `month-list.tsx`, `yearly-ahead.tsx`, `components/pay-schedule-sheet.tsx`. Modify `App.tsx`, `pages/calendar.tsx` (import the moved form).

**Consumes:** everything from Task 2; `useBills`, `usePayments`, `usePaySchedule`; `useMarkPaidDialog().openDialog(bill, dueDate, paymentId?)`.

**Produces:** `PayScheduleSheet({ open, onOpenChange })`, holding `PayScheduleForm` and `describeSchedule` moved from `calendar.tsx`.

- [ ] **Step 1:** Month strip: under 90px tall, one button per window month with name, bar, total; past bars `paid` at low opacity, current `brand`, future dashed outline; selected month `now` fill and `sel` border. Scrolls sideways and keeps the selection in view; left/right arrows move; selection lives in `?month=yyyy-MM`, invalid values fall back to the current month.
- [ ] **Step 2:** Headline and sub-line per spec ("$X left in December" / "$X expected in June" / "$X paid in October"; paid so far, yearly bills, variable delta, payday dates). The payday dates are a button opening the sheet; with no schedule it reads "Add pay schedule".
- [ ] **Step 3:** "Coming up" from `comingUp` + `withPaydays` (`from` = today for the current month, the 1st otherwise). Pay button only where `row.payable`; only the first payable one uses the primary variant. Overdue rows show "Overdue" in `due`.
- [ ] **Step 4:** "Paid" collapsed (`Collapsible`) while anything is unpaid, open otherwise. Side column: first four of `yearlyAhead`, rest collapsed, "set aside $X/mo". Clicking a bill name opens `BillHistorySheet`.
- [ ] **Step 5:** Empty (no bills): one "Add your first bill" button. Loading: `Skeleton`. A failed query shows a retry, not an empty month.
- [ ] **Step 6:** Point `/` at Summary. Keep `dashboard.tsx` on disk until Task 8.
- [ ] **Step 7:** Compare with `mockups/summary.html?pal=signal` at 1280, 620 and 375px, light and dark. `pnpm check && pnpm test`. Commit "Add the Summary page".

### Task 5: Year page

**Files:** Create `pages/year.tsx`, `components/year/year-grid.tsx`. Modify `App.tsx`.

- [ ] **Step 1:** Table from `buildRows`: rows grouped "Every month" (`isEveryMonth`) then "Yearly and periodic"; 12 month columns, row totals, column totals with small bars. Two payments in one cell show their sum and both in the tooltip.
- [ ] **Step 2:** Cells: paid shaded `paid` by amount relative to that bill's largest; `dueSoon` filled `primary`; `toPay` outlined `sel`; overdue outlined `due` with "!" and an `aria-label` saying overdue; expected dashed. Payable cells open Mark as Paid, others open the bill.
- [ ] **Step 3:** Column headings link to `/?month=yyyy-MM` and list that month's paydays, colored `mark` when there are more than `floor(30 / intervalDays)` (never for monthly schedules). Sticky name column; arrow keys move between cells; opens scrolled to the current month when narrow.
- [ ] **Step 4:** Point `/year` at it. Check both themes and 375px against `mockups/matrix.html?pal=signal`. `pnpm check`. Commit "Add the Year page".

### Task 6: Pay popover, bill sheets and Undo

**Files:** Modify `mark-paid-dialog.tsx`, `create-bill-dialog.tsx`, `edit-bill-dialog.tsx`, `bill-history-sheet.tsx`. Create `lib/undo-payment.ts` and `.test.ts`.

**Produces:** `canOfferUndo(bill: Bill, payments: Payment[], paymentId: number, after: "next" | "none" | "final"): boolean` and `undoPayment(paymentId: number, previous: { amount: string; confirmationNumber: string | null }): Promise<void>`.

- [ ] **Step 1:** Write tests: `canOfferUndo` is `false` for Auto Pay, for `"final"`, and when the bill already had another unpaid payment before paying (revert could delete it); `true` for an ordinary bill with `"next"` or `"none"`. With a mocked `fetch`, `undoPayment` calls the revert endpoint, then an update carrying the old amount.
- [ ] **Step 2:** Run, expect FAIL; implement; expect PASS.
- [ ] **Step 3:** `undoPayment` = `POST /api/payments/:id/revert`, then `updatePaymentRequest(id, previous)`; the caller invalidates payments. Offer it as a toast action only when `canOfferUndo`. If the second call fails, say the amount may need correcting.
- [ ] **Step 4:** Mark as Paid: `Popover` anchored to the button at 640px and up, `Drawer` below. `openDialog` gains an optional fourth argument `anchor?: HTMLElement`. Same fields and Auto Pay warning.
- [ ] **Step 5:** Add and edit bill move from `Dialog` to right-side `Sheet`; fields unchanged.
- [ ] **Step 6:** Bill sheet gains Pay, Edit (passing `currentPaidPayment` so a paid amount can still be corrected), Archive (with its confirmation) and "Undo payment" on the latest paid entry (hidden for Auto Pay).
- [ ] **Step 7:** On the test database only: pay with each of the three options, Undo, edit, archive. `pnpm check && pnpm test`. Commit "Move bill actions into a popover and sheets".

### Task 7: Command menu and more menu

**Files:** Create `components/command-menu.tsx`, `components/more-menu.tsx`. Modify `app-header.tsx`, `layout.tsx`, `import-bills-dialog.tsx`.

**Produces:** `ImportBillsDialog({ open, onOpenChange })`, controlled.

- [ ] **Step 1:** `⌘K`/`Ctrl+K` and `/` open `CommandDialog`: payable rows ("Pay …"), every active bill (opens its sheet), Add bill, Import CSV, Toggle theme.
- [ ] **Step 2:** "More" menu (`DropdownMenu`): Import CSV, the notification enable/test action moved from `dashboard.tsx`, theme; below 520px also Find. Header then shows Find, theme, More, Add when wide; More and Add below 520px.
- [ ] **Step 3:** Recheck the 360px header rule, try each action, `pnpm check`. Commit "Add the command menu".

### Task 8: Retire old pages and finish

- [ ] **Step 1:** Delete `pages/dashboard.tsx`, `upcoming.tsx`, `calendar.tsx`, `components/stats-cards.tsx`, `bill-table.tsx`, and anything `pnpm check` then shows unused. Keep `month-budget.ts`. `/upcoming` and `/calendar` become `<Redirect to="/year" />`.
- [ ] **Step 2:** History and Analytics: wrap their sections in the card style; no behavior changes.
- [ ] **Step 2b:** Swap every `lucide-react` import outside `components/ui/` for the Phosphor equivalent. `grep -rl "lucide-react" client/src | grep -v components/ui` must print nothing.
- [ ] **Step 3:** Update `CLAUDE.md` (pages list, `year-model.ts` as the status source for Summary and Year).
- [ ] **Step 4:** `pnpm check && pnpm test && pnpm build`. Expected: all pass.
- [ ] **Step 5:** On the test database walk the spec's "Done means" list, plus CSV import and notifications. Report anything not checked. Commit "Retire the dashboard, upcoming and calendar pages".
