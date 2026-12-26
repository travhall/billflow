/**
 * Badge colors shared by every place a payment or bill status is shown.
 * Light mode uses the 700/800 shades and dark mode the 400 shades, so the
 * label text clears 4.5:1 on its own tint in both themes.
 */
export const STATUS_BADGE = {
  paid: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
  overdue: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30",
  pending: "bg-amber-500/10 text-amber-800 dark:text-amber-400 border-amber-500/30",
  upcoming: "bg-muted text-muted-foreground border-border",
} as const;

/** The "Auto" / "Auto Pay" pill. */
export const AUTO_BADGE = "bg-primary/5 text-primary dark:text-violet-300 border-primary/20";
