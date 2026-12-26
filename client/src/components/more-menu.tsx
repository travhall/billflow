import { useState } from "react";
import { Bell, DotsThree, FileArrowUp, MagnifyingGlass, Moon, Sun } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useThemeSwitch } from "@/hooks/use-theme-switch";
import { getNotificationPermission, requestNotificationPermission, sendTestNotification } from "@/lib/notifications";

interface MoreMenuProps {
  onFind: () => void;
  onImport: () => void;
}

export function MoreMenu({ onFind, onImport }: MoreMenuProps) {
  const { isDark, toggle } = useThemeSwitch();
  const [permission, setPermission] = useState(getNotificationPermission);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9 coarse:h-11 coarse:w-11" aria-label="More">
          <DotsThree className="h-5 w-5" weight="bold" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52 [&_[role=menuitem]]:gap-2 coarse:[&_[role=menuitem]]:min-h-11">
        {/* Narrow headers have no room for these two on their own. */}
        <DropdownMenuItem onSelect={onFind} className="min-[520px]:hidden">
          <MagnifyingGlass /> Find
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={toggle} className="min-[520px]:hidden">
          {isDark ? <Sun /> : <Moon />} {isDark ? "Light mode" : "Dark mode"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onImport}>
          <FileArrowUp /> Import CSV
        </DropdownMenuItem>
        {permission === "granted" ? (
          <DropdownMenuItem onSelect={sendTestNotification}>
            <Bell /> Send test notification
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={permission === "denied"}
            onSelect={() => requestNotificationPermission().then(setPermission)}
          >
            <Bell /> {permission === "denied" ? "Notifications blocked" : "Enable notifications"}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
