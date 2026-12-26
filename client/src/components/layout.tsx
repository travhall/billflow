import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { AppSidebar } from "./app-sidebar"
import { ThemeToggle } from "@/components/theme-toggle"

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "4.5rem",
  };

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex min-h-screen w-full bg-background font-sans transition-colors duration-300">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg focus:ring-2 focus:ring-ring"
        >
          Skip to content
        </a>
        <AppSidebar />
        
        <div className="flex flex-col flex-1 min-w-0 bg-background text-foreground">
          <header className="flex items-center justify-between p-2 border-b border-border bg-background/50 backdrop-blur-sm sticky top-0 z-50">
            <SidebarTrigger className="h-9 w-9 coarse:h-11 coarse:w-11" />
            <div className="flex items-center gap-2">
              <ThemeToggle />
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto focus:outline-none">
            <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-8">
              {children}
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}
