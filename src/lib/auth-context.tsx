"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
// An earlier version kept every account signed in on a device. That is gone: one account per browser. The key is only here so what
// that version saved (including other accounts' sign-in tokens) is wiped from browsers that still hold it.
const LEGACY_ACCOUNTS_STORAGE_KEY = "huzaestate_accounts";

// 'contractor' removed — nothing anywhere creates one (dead scaffolding in the original account
// model, matching access-service's accountRoles). Revisit if/when contractor work is scoped.
// 'organization_admin' — full-capability staff of an admin-created Organisation (see
// lib/admin/api.ts's AdminOrganization), scoped to that org and its countries via their own
// portal at /org-admin; admin-provisioned only, same as professional/administrator, never from
// public signup.
export type AccountRole = "customer" | "seller_manager" | "professional" | "supplier" | "organization_admin" | "administrator";

export interface Account {
  id: string;
  name: string;
  email: string;
  roles: AccountRole[];
  professionalProfileId?: string;
  /** organization_admin accounts only — which Organisation they belong to. */
  organizationId?: string;
  /** Customer accounts only — best-effort, IP-detected at signup, self-correctable via
   *  updateMyCountry() (see the account settings page). */
  country?: string;
  /** seller_manager accounts only — whether they're the actual property owner or a listing
   *  agent, chosen once on the become-a-seller form. Absent for anyone who signed up before
   *  this field existed; treat as "owner". */
  sellerType?: "owner" | "agent";
  /** seller_manager accounts with sellerType "agent" only — the brokerage/company they list
   *  under, shown on their listings. Set at become-a-seller signup or later via
   *  updateMyCompany() (see the Manager Portal's Landlord Profile tab). */
  companyName?: string;
  companyLogoUrl?: string;
  /** seller_manager accounts only — collected on the become-a-seller form, shown on their
   *  listings alongside email as a direct contact method. Absent for anyone who signed up
   *  before this field existed or never set one. */
  phone?: string;
  /** organization_admin accounts only — empty/absent means full access, see lib/orgPermissions.ts. */
  permissions?: string[];
  isApprovedSeller: boolean;
  /** The WhatsApp number this account signs in with, once proven with a code. */
  whatsappPhone?: string;
  /** The holder proved they read this email (confirm link, password reset, or Google/Apple). Client discounts need it. */
  emailVerified?: boolean;
  /** True for accounts created by an administrator (or the bootstrap admin account) that are
   * still on their own emailed, randomly generated password. The app should force a
   * change-password step before letting the account use anything else. */
  mustChangePassword?: boolean;
  /** Professional accounts only. False until the account has saved a complete public profile
   * (see PUT /professionals/me) — the app should force that step next, same as mustChangePassword. */
  profileCompleted?: boolean;
  /** Each of these roles has its own profile, so an account can hold both. False until that profile is saved complete. */
  professionalProfileCompleted?: boolean;
  supplierProfileCompleted?: boolean;
  path: string;
  /** The workspace used last (or the highest role the first time), remembered by the server across devices. */
  activeRole?: AccountRole;
}

export interface SignupInput {
  /** The page on this site the confirm link brings them back to after signing in. */
  next?: string;
  /** An access code sent to this email: it proves the inbox, so the account opens straight away (no confirm link). */
  accessCode?: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  termsAccepted: boolean;
  /** Street address / neighborhood — only collected on the become-a-seller signup form, so
   *  optional here for the plain customer /signup form which doesn't ask for it. */
  address?: string;
  /** Best-effort, silently detected via useCurrentCountry() — never a visible form field on
   *  either signup form. Lets an organization_admin's Users page scope customers by country. */
  country?: string;
  /** Only collected on the become-a-seller form — whether this account will be the actual
   *  property owner or a listing agent. See Property.ownerType for where this ends up shown. */
  sellerType?: "owner" | "agent";
  /** Only meaningful when sellerType is "agent" — optional at signup, editable later via
   *  updateMyCompany(). See Property.companyName/companyLogoUrl for where this ends up shown. */
  companyName?: string;
  companyLogoUrl?: string;
  /** Only collected on the become-a-seller form — see Property.ownerPhone for where this ends
   *  up shown. */
  phone?: string;
}

/** Google sign-in outcome; noAccount means no account exists for that Google identity and none was created. */
export type GoogleAuthResult = AuthResult | { ok: false; error: string; noAccount: true };

/** What the iOS app's Sign in with Apple returns to the page. */
export interface AppleCredential {
  identityToken: string;
  fullName?: string;
  email?: string;
}

export type AuthResult = { ok: true; account: Account; token: string } | { ok: false; error: string; reason?: string };
/** A new email+password account has no session yet: its holder must open the link emailed to them first. */
export type SignupResult = AuthResult | { ok: true; confirmEmail: true; email: string; emailSent: boolean };

export interface CreateUserInput {
  firstName: string;
  lastName: string;
  email: string;
  roleType: Extract<AccountRole, "administrator" | "professional" | "supplier" | "organization_admin" | "seller_manager">;
  /** Required when roleType is "professional" — chosen once at creation, not editable by the
   * professional themselves afterwards (see access-service's professionals module). */
  professionalKind?: "individual" | "firm";
  /** Required when roleType is "professional" — the country they operate in. Called by an
   * organization_admin, the backend restricts this to their own organisation's countries. */
  country?: string;
  /** Optional, only meaningful when roleType is "professional" and `country` has real district
   * data (lib/regions.ts — Rwanda only at launch). */
  district?: string;
  /** Only used/meaningful when roleType is "organization_admin"; ignored server-side if the
   * caller is themselves an organization_admin (they can only add staff to their own org) — see
   * access-service's createUserByAdmin. Required when a platform administrator is the caller. */
  organizationId?: string;
  /** Optional, only used when roleType is "organization_admin" — a cosmetic display label
   * (e.g. "Account Manager"). */
  title?: string;
  /** Only meaningful when roleType is "organization_admin" and the caller is themselves an
   * organization_admin (a platform admin provisioning an org's first staff member always gets
   * full access, see access-service's createUserByAdmin) — omit for full access, or pass a
   * subset from lib/orgPermissions.ts's ORG_PERMISSIONS to narrow it. */
  permissions?: string[];
  /** Only meaningful when roleType is "organization_admin" — a narrower scope than their org's
   * whole countries list (lib/regions.ts). Omit for the org's full country scope. */
  scopeDistricts?: string[];
}

export type CreateUserResult = { ok: true; emailDelivered: boolean } | { ok: false; error: string };


interface AuthContextValue {
  isLoggedIn: boolean;
  signup: (input: SignupInput) => Promise<SignupResult>;
  loginWithCredentials: (email: string, password: string, rememberMe?: boolean) => Promise<AuthResult>;
  /** Signs in with a Google ID token. A new Google identity gets a customer account only when termsAccepted is true (sign-up page). */
  loginWithGoogle: (idToken: string, options?: { termsAccepted?: boolean; country?: string }) => Promise<GoogleAuthResult>;
  /** Sign in with Apple (iOS app): Apple's identity token, plus the name and email Apple gives only the first time. */
  loginWithApple: (credential: AppleCredential, options?: { termsAccepted?: boolean; country?: string }) => Promise<GoogleAuthResult>;
  /** Signs in with the code WhatsApp sent to a verified number (see WhatsappApi.requestCode). */
  loginWithWhatsapp: (phone: string, code: string) => Promise<AuthResult>;
  logout: () => void;
  isApprovedSeller: boolean;
  /** Re-fetches /auth/me and updates the local account — used after a backend-driven role/plan
   * change the client didn't cause directly (payment-service granting seller_manager after a
   * free-tier pick or a Stripe webhook, a professional completing their profile, etc). */
  refreshAccount: (sessionToken?: string, makeActive?: AccountRole) => Promise<void>;
  /** Signs in with a session token obtained elsewhere (the iOS app's Google sign-in sheet hands one back). Returns the account, or null. */
  adoptSession: (sessionToken: string) => Promise<Account | null>;
  /** True once the initial session check (validating any stored token against the
   * backend) has finished. Use this to avoid gating protected content on the
   * initial `false` value of `isLoggedIn`, which is only a default until then. */
  isAuthReady: boolean;
  account: Account | null;
  activeRole: AccountRole;
  switchRole: (role: AccountRole) => boolean;
  /** The current JWT, for authenticated calls to OTHER backend services (property-service,
   * etc.) — those verify it locally against the same shared secret access-service signs
   * with, so no extra round-trip through access-service is needed. Null when logged out. */
  token: string | null;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthResult>;
  /** Administrator-only (backend rejects otherwise). Creates an Administrator, Professional, or
   * Organisation Member account with its own random password, emailed to it — never returned here. */
  createUser: (input: CreateUserInput) => Promise<CreateUserResult>;
  /** Customer accounts only (backend rejects otherwise) — lets a customer correct the
   *  best-effort, IP-detected country captured at signup. Pass "" to clear it. */
  updateMyCountry: (country: string) => Promise<AuthResult>;
  updateMyCompany: (input: { companyName?: string; companyLogoUrl?: string }) => Promise<AuthResult>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

// The iOS app is a buyer app: seller accounts cannot sign in there (web and Android are unchanged).
const IOS_SELLER_BLOCKED_MESSAGE = "Seller accounts can't sign in to the app. Please use huzaestate.com in your browser.";
const isIosAppBrowser = () => typeof navigator !== "undefined" && navigator.userAgent.includes("HuzaEstateApp") && !navigator.userAgent.includes("Android");
const blockedInIosApp = (account: { roles?: string[] } | null | undefined) => isIosAppBrowser() && !!account?.roles?.includes("seller_manager");
const TOKEN_STORAGE_KEY = "huzaestate_token";
const ROLE_STORAGE_KEY = "huzaestate_active_role";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8081/api/access-service";

function deriveActiveRole(account: Account, preferred?: string | null): AccountRole {
  if (preferred && account.roles.includes(preferred as AccountRole)) return preferred as AccountRole;
  if (account.roles.includes("administrator")) return "administrator";
  if (account.roles.includes("professional")) return "professional";
  if (account.roles.includes("supplier")) return "supplier";
  if (account.isApprovedSeller && account.roles.includes("seller_manager")) return "seller_manager";
  if (account.roles.includes("organization_admin")) return "organization_admin";
  return "customer";
}

async function parseErrorMessage(res: Response): Promise<string> {
  return (await parseError(res)).error;
}

async function parseError(res: Response): Promise<{ error: string; reason?: string }> {
  try {
    const data = await res.json();
    return { error: data?.message || data?.error || "Something went wrong. Please try again.", reason: typeof data?.reason === "string" ? data.reason : undefined };
  } catch {
    return { error: "Something went wrong. Please try again." };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isApprovedSeller, setIsApprovedSeller] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [activeRole, setActiveRole] = useState<AccountRole>("customer");
  const [token, setToken] = useState<string | null>(null);

  const applySession = (nextToken: string, nextAccount: Account) => {
    let preferredRole: string | null = null;
    try { preferredRole = localStorage.getItem(ROLE_STORAGE_KEY); } catch { /* ignore */ }
    const role = deriveActiveRole(nextAccount, nextAccount.activeRole ?? preferredRole);
    setToken(nextToken);
    setAccount(nextAccount);
    setIsLoggedIn(true);
    setIsApprovedSeller(nextAccount.isApprovedSeller);
    setActiveRole(role);
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
      localStorage.setItem(ROLE_STORAGE_KEY, role);
    } catch { /* ignore */ }
  };

  const clearSession = () => {
    setToken(null);
    setAccount(null);
    setIsLoggedIn(false);
    setIsApprovedSeller(false);
    setActiveRole("customer");
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(ROLE_STORAGE_KEY);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    let storedToken: string | null = null;
    try {
      storedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(LEGACY_ACCOUNTS_STORAGE_KEY);
    } catch { /* ignore */ }
    if (!storedToken) {
      // No stored session to validate — reading that fact requires a one-time client sync.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsAuthReady(true);
      return;
    }
    (async () => {
      try {
        // Roles/isApprovedSeller are re-fetched live from the backend on every
        // load instead of trusted from a cached blob — access is driven by MongoDB, not
        // a value frozen at the moment the token was issued.
        const res = await fetch(`${API_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${storedToken}` },
        });
        if (!res.ok) throw new Error("unauthenticated");
        const data = await res.json();
        // A fresh token comes back when the account's roles changed since this one was issued.
        if (blockedInIosApp(data.account as Account)) throw new Error("seller blocked in iOS app");
        applySession((data.token as string | undefined) ?? (storedToken as string), data.account as Account);
      } catch {
        // The stored session no longer works: the person signs in again.
        clearSession();
      } finally {
        setIsAuthReady(true);
      }
    })();
  }, []);

  // Another tab switched or signed out: this one reloads so it never shows one account while the browser is on another.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_STORAGE_KEY) window.location.reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // When the server turns this browser's own session away (it ran out, or the password was changed elsewhere), the person is signed out
  // at once and the protected pages send them to the sign-in page, instead of the page staying open with a "session expired" error.
  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      const res = await original(input, init);
      if (res.status === 401) {
        try {
          const sent = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get("authorization");
          const stored = localStorage.getItem(TOKEN_STORAGE_KEY);
          if (sent && stored && sent === `Bearer ${stored}`) {
            res.clone().json().then((body) => {
              if (/session has expired|sign in/i.test(String(body?.message))) clearSession();
            }).catch(() => { /* not a message we know: leave it */ });
          }
        } catch { /* leave the response as it is */ }
      }
      return res;
    };
    return () => { window.fetch = original; };
  }, []);

  const signup = async (input: SignupInput): Promise<SignupResult> => {
    try {
      const res = await fetch(`${API_URL}/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web" },
        body: JSON.stringify(input),
      });
      if (!res.ok) return { ok: false, error: await parseErrorMessage(res) };
      const data = await res.json();
      if (data.confirmEmail) return { ok: true, confirmEmail: true, email: String(data.email || input.email), emailSent: data.emailSent !== false };
      const nextAccount = data.account as Account;
      if (blockedInIosApp(nextAccount)) return { ok: false, error: IOS_SELLER_BLOCKED_MESSAGE };
      applySession(data.token as string, nextAccount);
      return { ok: true, account: nextAccount, token: data.token as string };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const loginWithCredentials = async (email: string, password: string, rememberMe = false): Promise<AuthResult> => {
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web" },
        body: JSON.stringify({ email, password, rememberMe }),
      });
      if (!res.ok) return { ok: false, ...(await parseError(res)) };
      const data = await res.json();
      const nextAccount = data.account as Account;
      if (blockedInIosApp(nextAccount)) return { ok: false, error: IOS_SELLER_BLOCKED_MESSAGE };
      applySession(data.token as string, nextAccount);
      return { ok: true, account: nextAccount, token: data.token as string };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const loginWithWhatsapp = async (phone: string, code: string): Promise<AuthResult> => {
    try {
      const res = await fetch(`${API_URL}/auth/whatsapp/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web" },
        body: JSON.stringify({ phone, code }),
      });
      if (!res.ok) return { ok: false, error: await parseErrorMessage(res) };
      const data = await res.json();
      const nextAccount = data.account as Account;
      if (blockedInIosApp(nextAccount)) return { ok: false, error: IOS_SELLER_BLOCKED_MESSAGE };
      applySession(data.token as string, nextAccount);
      return { ok: true, account: nextAccount, token: data.token as string };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const loginWithGoogle = async (idToken: string, options: { termsAccepted?: boolean; country?: string } = {}): Promise<GoogleAuthResult> => {
    try {
      const res = await fetch(`${API_URL}/auth/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web" },
        body: JSON.stringify({ idToken, ...options }),
      });
      if (!res.ok) {
        const data = await res.clone().json().catch(() => null);
        if (res.status === 404 && data?.reason === "no_account") return { ok: false, error: data.message, noAccount: true };
        return { ok: false, error: await parseErrorMessage(res) };
      }
      const data = await res.json();
      const nextAccount = data.account as Account;
      if (blockedInIosApp(nextAccount)) return { ok: false, error: IOS_SELLER_BLOCKED_MESSAGE };
      applySession(data.token as string, nextAccount);
      return { ok: true, account: nextAccount, token: data.token as string };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const loginWithApple = async (credential: AppleCredential, options: { termsAccepted?: boolean; country?: string } = {}): Promise<GoogleAuthResult> => {
    try {
      const res = await fetch(`${API_URL}/auth/apple`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web" },
        body: JSON.stringify({
          identityToken: credential.identityToken,
          fullName: credential.fullName || undefined,
          email: credential.email || undefined,
          ...(options.termsAccepted ? { allowCreate: true, termsAccepted: true, country: options.country } : {}),
        }),
      });
      if (!res.ok) {
        const data = await res.clone().json().catch(() => null);
        if (res.status === 404 && data?.reason === "no_account") return { ok: false, error: data.message, noAccount: true };
        return { ok: false, error: await parseErrorMessage(res) };
      }
      const data = await res.json();
      const nextAccount = data.account as Account;
      if (blockedInIosApp(nextAccount)) return { ok: false, error: IOS_SELLER_BLOCKED_MESSAGE };
      applySession(data.token as string, nextAccount);
      return { ok: true, account: nextAccount, token: data.token as string };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const endOnServer = (sessionToken: string | null) => {
    if (!sessionToken) return;
    // Best-effort: clears the httpOnly cookie server-side too. The token itself is
    // stateless, so failure here doesn't leave the client in a logged-in state.
    fetch(`${API_URL}/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-huza-client": "web", Authorization: `Bearer ${sessionToken}` },
    }).catch(() => { /* ignore */ });
  };

  // Signs out. One account per browser, so there is nothing else to move to.
  const logout = () => {
    endOnServer(token);
    clearSession();
  };

  const switchRole = (role: AccountRole) => {
    if (!account?.roles.includes(role)) return false;
    setActiveRole(role);
    try { localStorage.setItem(ROLE_STORAGE_KEY, role); } catch { /* preference remains session-only */ }
    // Remembered by the server too, so the next sign-in (on any device) opens this workspace. Best effort: switching never waits on it.
    if (token) {
      fetch(`${API_URL}/auth/me/active-role`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ role }),
      }).catch(() => { /* ignore */ });
    }
    return true;
  };

  // `sessionToken` is for the moment right after sign-up, when this function was made before there was a session and `token` is still empty.
  // `makeActive` opens that role's workspace when the account holds it now (a shop that has just been opened).
  const adoptSession = async (sessionToken: string): Promise<Account | null> => {
    try {
      const res = await fetch(`${API_URL}/auth/me`, { headers: { Authorization: `Bearer ${sessionToken}` } });
      if (!res.ok) return null;
      const data = await res.json();
      const nextAccount = data.account as Account;
      if (blockedInIosApp(nextAccount)) return null;
      applySession((data.token as string | undefined) ?? sessionToken, nextAccount);
      return nextAccount;
    } catch {
      return null;
    }
  };

  const refreshAccount = async (sessionToken?: string, makeActive?: AccountRole): Promise<void> => {
    const current = sessionToken ?? token;
    if (!current) return;
    try {
      const res = await fetch(`${API_URL}/auth/me`, { headers: { Authorization: `Bearer ${current}` } });
      if (!res.ok) return;
      const data = await res.json();
      const nextAccount = data.account as Account;
      // A new role (an access code, an administrator) needs a new token: the other services read the roles from it.
      if (data.token) {
        setToken(data.token as string);
        try { localStorage.setItem(TOKEN_STORAGE_KEY, data.token as string); } catch { /* ignore */ }
      }
      setAccount(nextAccount);
      setIsApprovedSeller(nextAccount.isApprovedSeller);
      if (makeActive && nextAccount.roles.includes(makeActive)) {
        setActiveRole(makeActive);
        try { localStorage.setItem(ROLE_STORAGE_KEY, makeActive); } catch { /* ignore */ }
      }
    } catch {
      /* best-effort — caller's UI already has a fallback for a stale account view */
    }
  };

  const changePassword = async (currentPassword: string, newPassword: string): Promise<AuthResult> => {
    if (!token) return { ok: false, error: "Please sign in again." };
    try {
      const res = await fetch(`${API_URL}/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) return { ok: false, error: await parseErrorMessage(res) };
      const data = await res.json();
      const nextAccount = data.account as Account;
      setAccount(nextAccount);
      return { ok: true, account: nextAccount, token };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const updateMyCountry = async (country: string): Promise<AuthResult> => {
    if (!token) return { ok: false, error: "Please sign in again." };
    try {
      const res = await fetch(`${API_URL}/auth/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-huza-client": "web", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ country }),
      });
      if (!res.ok) return { ok: false, error: await parseErrorMessage(res) };
      const data = await res.json();
      const nextAccount = data.account as Account;
      setAccount(nextAccount);
      return { ok: true, account: nextAccount, token };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const updateMyCompany = async (input: { companyName?: string; companyLogoUrl?: string }): Promise<AuthResult> => {
    if (!token) return { ok: false, error: "Please sign in again." };
    try {
      const res = await fetch(`${API_URL}/auth/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-huza-client": "web", Authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      });
      if (!res.ok) return { ok: false, error: await parseErrorMessage(res) };
      const data = await res.json();
      const nextAccount = data.account as Account;
      setAccount(nextAccount);
      return { ok: true, account: nextAccount, token };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  const createUser = async (input: CreateUserInput): Promise<CreateUserResult> => {
    if (!token) return { ok: false, error: "Please sign in again." };
    try {
      const res = await fetch(`${API_URL}/auth/admin/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-huza-client": "web", Authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      });
      if (!res.ok) return { ok: false, error: await parseErrorMessage(res) };
      const data = await res.json();
      return { ok: true, emailDelivered: data.emailDelivered === true };
    } catch {
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  };

  return (
    <AuthContext.Provider value={{ isLoggedIn, signup, loginWithCredentials, loginWithGoogle, loginWithApple, loginWithWhatsapp, logout, isApprovedSeller, refreshAccount, adoptSession, isAuthReady, account, activeRole, switchRole, token, changePassword, createUser, updateMyCountry, updateMyCompany }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
