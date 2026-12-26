import { useTheme } from "@/components/theme-provider";

/** Which theme is showing, and a flip between light and dark. */
export function useThemeSwitch() {
  const { theme, setTheme } = useTheme();
  const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return { isDark, toggle: () => setTheme(isDark ? "light" : "dark") };
}
