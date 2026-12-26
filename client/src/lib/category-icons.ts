import {
  ArrowsClockwise,
  DeviceMobile,
  Flame,
  GraduationCap,
  Heart,
  House,
  Lightning,
  LockKey,
  Receipt,
  ShieldCheck,
  WifiHigh,
  type Icon,
} from "@phosphor-icons/react";

const CATEGORY_ICONS = new Map<string, Icon>([
  ["Housing", House],
  ["Rent", House],
  ["Insurance", ShieldCheck],
  ["Education", GraduationCap],
  ["Internet", WifiHigh],
  ["Utilities", Lightning],
  ["Gas", Flame],
  ["Charity", Heart],
  ["Subscription", ArrowsClockwise],
  ["Subscriptions", ArrowsClockwise],
  ["Phone", DeviceMobile],
  ["VPN", LockKey],
]);

/** Categories are free text, so anything unknown gets the receipt. */
export function getCategoryIcon(category: string): Icon {
  return CATEGORY_ICONS.get(category) ?? Receipt;
}
