"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useIsNativeIosApp } from "@/lib/nativeApp";
import { canAccessPath } from "@/lib/navigation";
import { SIDEBAR_NAV_ITEMS } from "./SidebarNavItems";
import { CUSTOM_LINK_ICON, useMenu } from "@/lib/menus/menus";

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

function SidebarLinks({ collapsed }: { collapsed: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab");
  const { account } = useAuth();
  const iosApp = useIsNativeIosApp();
  // Only show links this account can actually open — e.g. a plain customer
  // shouldn't see "Professional Workspace" if they hold no professional/
  // contractor role (see src/lib/navigation.ts canAccessPath).
  const menu = useMenu("customer", SIDEBAR_NAV_ITEMS, {
    custom: (e) => ({ key: e.key, label: e.label, href: e.href ?? "/", iconPath: CUSTOM_LINK_ICON, isActive: (path) => path === e.href }),
  });
  // A link the administrator added is shown to everyone signed in.
  const items = menu.filter((item) => item.key.startsWith("custom-") || (canAccessPath(account, item.href) && !(iosApp && ["payments", "invoices", "contracts", "execution"].includes(item.key))));

  return (
    <nav aria-label="Account navigation" className="flex flex-col gap-1 px-2">
      {items.map((item) => {
        const active = item.isActive(pathname, tab);
        return (
          <Link
            key={item.key}
            href={item.href}
            title={collapsed ? item.label : undefined}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-medium transition-all ${collapsed ? "justify-center" : ""} ${
              active ? "bg-[#2ec440]/10 text-[#2ec440]" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <svg className="w-5 h-5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={item.iconPath} />
            </svg>
            {!collapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * Persistent, collapsible app sidebar shown on every page once logged in
 * (see AuthenticatedShell). Collapses to a narrow icon rail rather than
 * disappearing entirely, so account navigation is always reachable.
 */
export default function Sidebar({ collapsed, onToggleCollapse }: SidebarProps) {
  return (
    <aside
      className={`hidden lg:flex flex-col flex-shrink-0 border-r border-slate-100 bg-white sticky top-[65px] h-[calc(100vh-65px)] transition-all duration-200 ${
        collapsed ? "w-[72px]" : "w-64"
      }`}
    >
      <div className="flex-grow overflow-y-auto py-4">
        <Suspense fallback={null}>
          <SidebarLinks collapsed={collapsed} />
        </Suspense>
      </div>

      <button
        type="button"
        onClick={onToggleCollapse}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        className={`flex items-center gap-2 px-4 py-3.5 border-t border-slate-100 text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-colors ${
          collapsed ? "justify-center" : ""
        }`}
      >
        <svg className={`w-4 h-4 flex-shrink-0 transition-transform duration-200 ${collapsed ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
        </svg>
        {!collapsed && <span className="text-sm font-semibold">Collapse</span>}
      </button>
    </aside>
  );
}

export { SidebarLinks };
