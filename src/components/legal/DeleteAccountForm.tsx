"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Select from "@/components/shared/Select";
import { useAuth } from "@/lib/auth-context";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8081/api/access-service";
const REASONS: { value: string; label: string }[] = [
  { value: "no_longer_use", label: "I no longer use HuzaEstate" },
  { value: "another_account", label: "I have another account" },
  { value: "privacy", label: "I am worried about my privacy" },
  { value: "too_many_emails", label: "I get too many emails or notifications" },
  { value: "not_found_what_needed", label: "I did not find what I needed" },
  { value: "other", label: "Other" },
];
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition-colors focus:border-[#2ec440] focus:ring-2 focus:ring-[#2ec440]/20";

async function post(path: string, body: unknown): Promise<{ ok: true; data: { deleted?: boolean } | null } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-huza-client": "web" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true, data: await res.json().catch(() => null) };
    const data = await res.json().catch(() => null);
    return { ok: false, error: typeof data?.message === "string" ? data.message : "Something went wrong. Please try again." };
  } catch {
    return { ok: false, error: "Could not reach the server. Please try again." };
  }
}

function Panel({ tone, children }: { tone: "ok" | "error"; children: React.ReactNode }) {
  const style = tone === "ok" ? "border-[#2ec440]/30 bg-[#2ec440]/10 text-slate-800" : "border-red-100 bg-red-50 text-red-700";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm font-semibold ${style}`}>
      {children}
    </p>
  );
}

function Confirm({ token }: { token: string }) {
  const { token: session, logout } = useAuth();
  const [state, setState] = useState<"working" | "deleted" | "confirmed" | { error: string }>("working");
  useEffect(() => {
    let cancelled = false;
    post("/auth/delete-account-confirm", { token }).then((result) => {
      if (cancelled) return;
      if (!result.ok) return setState({ error: result.error });
      setState(result.data?.deleted === true ? "deleted" : "confirmed");
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // When this browser was signed in to the account that is now gone, it signs out here too.
  useEffect(() => {
    if (state !== "deleted" || !session) return;
    fetch(`${API_URL}/auth/me`, { headers: { Authorization: `Bearer ${session}` } })
      .then((res) => {
        if (res.status === 401) logout();
      })
      .catch(() => {});
  }, [state, session, logout]);

  if (state === "working") return <p className="text-sm font-semibold text-slate-500">Deleting your account…</p>;
  if (state === "deleted") return <Panel tone="ok">Your account is deleted.</Panel>;
  if (state === "confirmed") return <Panel tone="ok">Your request is confirmed. Our team will delete your account.</Panel>;
  return <Panel tone="error">{state.error}</Panel>;
}

function Request() {
  const { account } = useAuth();
  // Signed in, the account's own address is filled in (also when the account finishes loading after the form appears),
  // until the person types something else.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const email = typedEmail ?? account?.email ?? "";
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const result = await post("/auth/delete-account-request", { email: email.trim(), reason, message: reason === "other" ? message.trim() : undefined });
    setBusy(false);
    if (result.ok) setSent(true);
    else setError(result.error);
  }

  if (sent) {
    return <Panel tone="ok">If an account exists for that address, we have emailed a link to confirm the request. Open it to finish. Nothing is deleted until you do.</Panel>;
  }

  return (
    <form id="request" onSubmit={submit} className="space-y-4 scroll-mt-24">
      {error && <Panel tone="error">{error}</Panel>}
      <label className="block text-sm font-bold text-slate-700">
        Email address of your account
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setTypedEmail(e.target.value)} className={`${inputClass} mt-2 font-normal`} />
      </label>
      <label className="block text-sm font-bold text-slate-700">
        Reason
        <Select value={reason} onChange={(e) => setReason(e.target.value)} required className={`${inputClass} mt-2 font-normal`}>
          <option value="" disabled>
            Choose a reason
          </option>
          {REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </label>
      {reason === "other" && (
        <label className="block text-sm font-bold text-slate-700">
          Tell us your reason
          <textarea rows={3} maxLength={1000} required value={message} onChange={(e) => setMessage(e.target.value)} className={`${inputClass} mt-2 font-normal`} />
        </label>
      )}
      <button
        type="submit"
        disabled={busy || !reason}
        className="min-h-12 w-full rounded-xl bg-slate-900 px-6 text-sm font-bold text-white shadow-lg transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      >
        {busy ? "Sending…" : "Request account deletion"}
      </button>
    </form>
  );
}

function Body() {
  const token = useSearchParams().get("confirm");
  return token ? <Confirm token={token} /> : <Request />;
}

/** The request form of the public /delete-account page. Opened from the emailed link (?confirm=...), it confirms the request instead. */
export default function DeleteAccountForm() {
  return (
    <Suspense fallback={null}>
      <Body />
    </Suspense>
  );
}
