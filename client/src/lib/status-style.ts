/**
 * Badge colors shared by every place a payment or bill status is shown.
 * The tokens are tuned per theme so label text stays readable on its tint.
 * `due` (amber) is reserved for overdue.
 */
export const STATUS_BADGE = {
  paid: "bg-paid/10 text-paid border-paid/30",
  overdue: "bg-due/10 text-due border-due/40",
  pending: "bg-now text-mark border-sel",
  upcoming: "bg-muted text-muted-foreground border-border",
} as const;

/** The "Auto" / "Auto Pay" pill. */
export const AUTO_BADGE = "bg-muted text-muted-foreground border-border";
