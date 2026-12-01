import { Suspense } from "react";
import { AppNav, AppNavFallback } from "@/components/app-nav";
import { Logo } from "@/components/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarInset,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { UserMenu } from "@/components/user-menu";
import { getCurrentUser, isManager } from "@/lib/dal";

/*
 * The shell (sidebar, header) is static and prerendered. The parts that
 * depend on who is logged in (manager-only links, the user menu) read the
 * session, so they stream in behind <Suspense>, as Cache Components requires.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader className="p-3">
          <Logo className="group-data-[collapsible=icon]:[&>span:last-child]:hidden" />
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <Suspense fallback={<AppNavFallback />}>
              <NavForUser />
            </Suspense>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <Suspense fallback={<Skeleton className="h-12 w-full rounded-lg" />}>
            <CurrentUserMenu />
          </Suspense>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <span className="text-sm text-muted-foreground">
            Restaurant inventory
          </span>
        </header>
        <div className="mx-auto w-full max-w-6xl flex-1 p-4 md:p-6">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

async function NavForUser() {
  const user = await getCurrentUser();
  return <AppNav showManagerLinks={isManager(user)} />;
}

async function CurrentUserMenu() {
  const user = await getCurrentUser();
  return <UserMenu name={user.name} email={user.email} role={user.role} />;
}
