"use client";

import {
  ClipboardList,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Truck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

const NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/inventory", label: "Inventory", icon: Package },
  { href: "/suppliers", label: "Suppliers", icon: Truck },
  { href: "/orders", label: "Purchase orders", icon: ClipboardList },
];

const MANAGER_NAV = [{ href: "/users", label: "Users", icon: Users }];

/**
 * Sidebar links with the current page highlighted. `showManagerLinks` comes
 * from the server after the session is read, so this renders inside <Suspense>.
 */
export function AppNav({ showManagerLinks }: { showManagerLinks: boolean }) {
  const pathname = usePathname();
  return (
    <NavLinks
      links={showManagerLinks ? [...NAV, ...MANAGER_NAV] : NAV}
      pathname={pathname}
    />
  );
}

/**
 * Placeholder while the session loads. It doesn't call usePathname(): on
 * dynamic routes like /orders/[id] the URL is only known at request time,
 * so reading it here would block prerendering of the static shell.
 */
export function AppNavFallback() {
  return <NavLinks links={NAV} />;
}

function NavLinks({
  links,
  pathname,
}: {
  links: typeof NAV;
  pathname?: string;
}) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenu className="gap-1">
      {links.map(({ href, label, icon: Icon }) => (
        <SidebarMenuItem key={href}>
          <SidebarMenuButton
            asChild
            tooltip={label}
            isActive={
              !!pathname &&
              (pathname === href || pathname.startsWith(`${href}/`))
            }
          >
            <Link href={href} onClick={() => setOpenMobile(false)}>
              <Icon />
              <span>{label}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
