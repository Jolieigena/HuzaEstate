"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth, type AccountRole } from "@/lib/auth-context";
import { ROLE_LABELS, availableRoles, roleHome } from "@/lib/navigation";
import { useLanguage } from "@/lib/i18n/language";
import { OPEN_ADD_ROLE_EVENT, requestableRolesFor } from "@/lib/roleRequests/api";
import { useIsNativeIosApp } from "@/lib/nativeApp";

const itemClass = "block w-full px-4 py-2 text-left text-sm text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900";
const groupClass = "mt-1 border-t border-slate-50 pt-1";

// The workspace a page belongs to, so the menu follows where you are: on /manager "My Dashboard" is the Owner Portal even
// if the account last used another workspace. Public pages belong to none, and fall back to the account's current one.
function workspaceOfPath(pathname: string): AccountRole | null {
  const within = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
  if (within("/admin")) return "administrator";
  if (within("/org-admin")) return "organization_admin";
  if (within("/manager") || within("/post-property")) return "seller_manager";
  if (within("/professional")) return "professional";
  if (within("/supplier")) return "supplier";
  if (["/dashboard", "/studio", "/execution", "/payments", "/invoices", "/contracts"].some(within)) return "customer";
  return null;
}

/** The inside of the account (avatar) menu, the same in every header on every page, so the menu never changes as
 *  someone moves between the public site and their portals. What is listed depends only on the account's roles:
 *  its own dashboard, the customer pages (only for accounts that can open them), the other workspaces it can
 *  switch to, then Change password and Log out. */
export default function AccountMenuPanel({ onNavigate }: { onNavigate: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useLanguage();
  const { account, activeRole: storedRole, switchRole, logout } = useAuth();
  const roles = availableRoles(account);
  const fromPath = workspaceOfPath(pathname);
  const activeRole = fromPath && roles.includes(fromPath) ? fromPath : storedRole;
  const isCustomer = roles.includes("customer");
  // Professionals design for clients in the studio as well, though the rest of the customer pages are not theirs.
  const canUseStudio = isCustomer || roles.includes("professional");
  // Furniture orders can be placed by anyone who is not running the platform or a supplier business.
  const canOrder = roles.some((role) => role === "customer" || role === "seller_manager" || role === "professional");
  // The iOS app has no seller tools: no seller dashboard, no "Become a seller" and no switching to the seller role there.
  const iosApp = useIsNativeIosApp();
  const otherWorkspaces = roles.filter((role) => role !== activeRole && !(iosApp && role === "seller_manager"));
  const heldRoles: AccountRole[] = account?.roles ?? [];
  const requestable = requestableRolesFor(heldRoles);
  const canBecomeSeller = !iosApp && !!account && !heldRoles.includes("administrator") && !heldRoles.includes("organization_admin") && !heldRoles.includes("seller_manager");

  const switchTo = (role: (typeof roles)[number]) => {
    onNavigate();
    if (switchRole(role)) router.push(roleHome(role));
  };

  return (
    <>
      <div className="mb-1 border-b border-slate-50 px-4 py-2">
        <div className="truncate text-sm font-bold text-slate-900">{account?.name ?? t("HuzaEstate account")}</div>
        <div className="truncate text-xs text-slate-500">{account?.email ?? ""}</div>
        <div className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t(ROLE_LABELS[activeRole])}</div>
      </div>

      {!(iosApp && activeRole === "seller_manager") && (
        <Link href={roleHome(activeRole)} onClick={onNavigate} className={itemClass}>
          {t("My Dashboard")}
        </Link>
      )}
      <Link href="/properties" onClick={onNavigate} className={itemClass}>
        {t("Browse Properties")}
      </Link>

      {(canUseStudio || canOrder) && (
        <div className={groupClass}>
          {isCustomer && (
            <Link href="/dashboard?tab=saved" onClick={onNavigate} className={itemClass}>
              {t("Saved Homes")}
            </Link>
          )}
          {canUseStudio && (
            <>
              <Link href="/studio/build" onClick={onNavigate} className={itemClass}>
                {t("Build Projects")}
              </Link>
              <Link href="/studio/renovate" onClick={onNavigate} className={itemClass}>
                {t("Renovation Projects")}
              </Link>
            </>
          )}
          {isCustomer && (
            <Link href="/design-requests" onClick={onNavigate} className={itemClass}>
              {t("My design requests")}
            </Link>
          )}
          {canOrder && (
            <Link href="/shop/orders" onClick={onNavigate} className={itemClass}>
              {t("My Orders")}
            </Link>
          )}
        </div>
      )}

      {(otherWorkspaces.length > 0 || requestable.length > 0 || canBecomeSeller) && (
        <div className={groupClass}>
          {otherWorkspaces.length > 0 && <div className="px-4 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t("Switch role")}</div>}
          {otherWorkspaces.map((role) => (
            <button key={role} type="button" onClick={() => switchTo(role)} className={itemClass}>
              {t(ROLE_LABELS[role])}
            </button>
          ))}
          {canBecomeSeller && (
            <Link href="/become-a-seller" onClick={onNavigate} className={itemClass}>
              {t("Become a seller")}
            </Link>
          )}
          {requestable.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onNavigate();
                window.dispatchEvent(new Event(OPEN_ADD_ROLE_EVENT));
              }}
              className={itemClass}
            >
              {t("Add a role")}
            </button>
          )}
        </div>
      )}

      <div className={groupClass}>
        {isCustomer && (
          <Link href="/dashboard/settings" onClick={onNavigate} className={itemClass}>
            {t("Settings")}
          </Link>
        )}
        <Link href="/change-password" onClick={onNavigate} className={itemClass}>
          {t("Change password")}
        </Link>
        <Link href="/delete-account#request" onClick={onNavigate} className={itemClass}>
          {t("Delete account")}
        </Link>
        <button
          type="button"
          onClick={() => {
            onNavigate();
            logout();
          }}
          className="w-full px-4 py-2 text-left text-sm font-semibold text-red-600 transition-colors hover:bg-red-50"
        >
          {t("Log out")}
        </button>
      </div>
    </>
  );
}
