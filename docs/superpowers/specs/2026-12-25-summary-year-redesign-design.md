# BillFlow redesign: Summary and Year

Status: approved, building. Items marked **(my call)** were not discussed; change any of them.
Theme is chosen (Signal, see Look). Small visual details can still change during the build.

## Intent

Features are in a good place. The look and the information priority are not. Make the app
sleeker, denser and clearer, built around how its owner thinks about bills: **month by
month, over a year**. Pay cycles stay visible but are not the main axis.

## Goals

- See what is left this month, and what is coming, without scrolling past solved problems.
- See a rolling twelve months at once, including which months are heavy and why.
- Keep pay cycles visible.
- Replace modal-for-everything with a popover and side sheets.
- Keep the features listed under "Done means" reachable.

## Non-goals

- Analytics redesign (little history yet; revisit when there is).
- Database schema changes or new server features.
- Budgeting by paycheck or take-home tracking.

## Anti-goals

- Many equally loud Pay buttons.
- The same bill listed in two tables on one screen.
- A paycheck-first layout.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| Ledger: one dense list, grouped | Fast to act in, weak sense of the year | Not chosen; its "left this month" headline is kept |
| Paycheck: bills by pay period | Good for cash timing, not the owner's mental model | Not chosen; pay cycles kept as a secondary layer |
| Command center | Too close to the current app | Rejected |
| **Summary + Year** | Two views on one month model; Year is wide on phones | **Chosen** |

## Views and navigation

A top strip replaces the sidebar: Summary, Year, History, Analytics. It is one sticky row at
every width. Below 720px the Find and Add buttons become icons only. Below 520px the tabs
tighten and the theme toggle moves into the command menu. The most condensed window and a phone
must show all four tabs without scrolling.

| Today | Becomes |
|---|---|
| Dashboard `/` | Summary `/` |
| Upcoming, Calendar | Year `/year`; old routes redirect |
| History | Kept, new styling only; CSV export stays |
| Analytics | Kept, new styling only; category budgets, ended bills and reopen stay here |

Theme toggle and install prompt stay.

Also kept from today's dashboard (added while planning): CSV import and the notification
enable/test action, in a "More" menu in the header; correcting a paid amount and undoing a paid
payment, in the bill sheet. A current-month bill with no payment row yet can still be paid.

Dropped on purpose: the dashboard's sortable table and stat cards, and the calendar's
day-by-day grid. Months older than the window are reached through History.

## Shared month model

One pure client module that both views read.

**Window:** three months back, the current month, eight ahead. Moves with today.

**Month:** a payment belongs to the month of its due date.

**Rows:** real payments, plus projected rows for active bills in current and future months
that have no payment row yet. Projection follows the bill's repeat rule (`frequency`,
`intervalMonths`, `intervalYears`, `dueDay`, `dueMonth`, `anchorYear`), reusing
`shared/date-utils.ts`. Past months are never projected. Archived and ended bills get no
projections; their paid history still counts in past months **(my call)**. A bill paid with
"don't queue" still shows as expected in later months, since it is still active **(my call)**.

**Amounts:** real rows use the payment amount; projected rows use `defaultAmount`. Sum in cents.

**States:**

| State | Rule |
|---|---|
| Paid | payment is paid |
| Overdue | unpaid, due date passed |
| Due soon | unpaid real payment, due within 7 days |
| To pay | unpaid real payment due by the end of next month |
| Expected | projected, or a real payment due after next month |

Overdue uses a reserved warning color with a label, not color alone.

**Derived figures:**

- *Yearly and periodic bills:* active bills that do not repeat every month.
- *Set aside per month:* what those cost per year, divided by twelve.

## Summary

Top to bottom:

Most important information first; the chart stays small.

1. **Month strip,** under 90px tall: each month shows its name, a short bar and its total. Past,
   current and future months look different. It scrolls sideways when narrow and keeps the
   selected month in view. Click or arrow keys select a month; the selection is kept in the URL.
3. **Headline** for the selected month: "$X left in December" if anything is overdue, due soon
   or to pay; "$X expected in June" if everything unpaid is expected; "$X paid in October" if
   nothing is unpaid. One line under it: paid so far, how much is yearly bills, and how far
   paid variable bills came in above or below their `defaultAmount` **(my call)**. The same line
   lists the month's payday dates. There are no per-paycheck totals.
3. **Coming up:** one list of unpaid bills in date order (overdue first, including anything
   overdue from earlier months), plus, in the current month, bills due in the first 14 days of
   next month. A thin "Payday" marker sits between bills where a payday falls. Only the soonest
   bill gets the solid Pay button. Expected rows have none.
4. **Paid:** collapsed to a count and total while anything is unpaid.
5. **Side column:** the next four yearly bills, the rest collapsed, and the set-aside figure.
   Stacks under the lists on narrow screens.

No bills yet: show one prompt to add the first bill.

## Year

A grid: bills as rows (every month, then yearly and periodic), the window's months as columns,
a row total and column totals. Cells show the amount and state; paid cells are shaded darker
when high for that bill. Clicking an unpaid real cell opens Mark as Paid; a paid or expected
cell opens the bill. Month headings link to that month in Summary and list that month's
paydays. Bill names stay pinned while scrolling sideways. Arrow keys move between cells.

## Pay schedule

Uses the saved `pay_schedules` record, both types (every N days, or fixed days of the month).
The schedule editor currently lives on the Calendar page; it **moves** to a sheet opened from
the payday dates on Summary. With no schedule, Summary shows "Add pay schedule" there and Year
shows no dates. Year colors a month's dates when it has more paydays than usual for the interval
(three when biweekly). Paycheck amounts and bank connections are not part of this work.

## Overlays

- **Mark as Paid:** popover beside the button; bottom sheet on phones. Same fields as today:
  amount, date paid, confirmation number, and queue next / don't queue / final payment. Keeps
  the Auto Pay warning.
- **Undo:** a toast offers Undo only when it can restore the data exactly, including removing a
  queued next payment. Never for Auto Pay bills. If the existing revert cannot do that, ship
  the toast without Undo.
- **Add and edit bill:** right-side sheet with all current fields.
- **Bill detail:** side sheet with history, next payment, Pay, Edit and Archive. This is also
  how to pay further ahead than next month. Archive keeps its confirmation.
- **Command menu** (`⌘K`, using the installed `cmdk`): pay, find a bill, add a bill, switch
  theme **(my call)**. `N` still adds a bill; `/` opens the menu.

## Look

**Theme: Signal, softened (chosen).** Neutral graphite with one lime that marks what needs
action. Colors live in theme tokens.

| Token | Use | Light | Dark |
|---|---|---|---|
| `bg` | page | `#f4f5f1` | `#15171c` |
| `surface` | cards, header | `#ffffff` | `#1d2027` |
| `panel` | popovers, sheets | `#ffffff` | `#252933` |
| `ink` | text | `#23262d` | `#dde0e6` |
| `muted` | secondary text | `#5f6470` | `#9ca2ae` |
| `line` | borders, dividers | `#e6e8e1` | `#2f333e` |
| `hover` | hovered row | `#f5f6f1` | `#272b35` |
| `now` | current or selected month fill | `#f2f7dd` | `#2a3021` |
| `accent` | current month bar, focus ring | `#353a45` | `#c3d985` |
| `cta` / `on-cta` | primary button, due-soon cell | `#d6ea85` / `#232a0c` | `#c3d985` / `#1a1f0d` |
| `mark` | readable lime: payday lines, links | `#586719` | `#c3d985` |
| `sel` | selection and open-cell outline | `#b4c95a` | `#8a9d52` |
| `paid` | paid bars and cells, shaded by amount | `#5c6370` | `#969fb0` |
| `due` | overdue warning | `#9c4900` | `#ffb45c` |

Lime is a fill or outline in light mode, never text; text uses `mark`.

**Layout surfaces:** month strip, month list, yearly bills and the Year grid each sit in a
rounded card (12px radius, 1px `line` border, no shadow) on `bg`. Inside a card, rows are
separated by flat rules. Do not nest cards.

**(my call, taken from the mockups)** Spline Sans for text and Spline Sans Mono for amounts.
Status colors are reserved for status. Phosphor replaces lucide for app icons (a new
dependency); vendored shadcn components keep their own. History and Analytics take the same
tokens and card treatment.

## Constraints

- The database holds real data. No destructive changes; no test payments against it.
- The working tree has uncommitted client changes from earlier work. Commit them first.
- Use the existing calendar-day date helpers. The mockups' date handling is throwaway.
- `mockups/` is a visual reference only. It contains real bill data and stays out of git.

## Done means

- The month model has unit tests: projection for each repeat rule, state rules, payday
  marker placement for both schedule types, and month and year boundaries.
- Summary and Year match the mockups' structure in light and dark, on desktop and phone.
- Pay, add, edit, archive, final payment, CSV export and pay schedule editing all work.
- `pnpm check`, `pnpm test` and `pnpm build` pass.

## Left to the builder

File layout, component breakdown, how fonts are loaded, animation, and build order. A sensible
order: month model, shell and tokens, Summary, Year, overlays, retire old pages.
