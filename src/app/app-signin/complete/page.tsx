"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { accountDestination } from "@/lib/navigation";

/** Opened inside the iOS app after its Safari sign-in sheet (/app-signin) hands back a session: signs the app in with it and moves on,
 *  replacing this address so the token does not stay in the history. */
function Complete() {
  const sessionToken = useSearchParams().get("token") ?? "";
  const { adoptSession } = useAuth();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !sessionToken) return;
    started.current = true;
    adoptSession(sessionToken).then((account) => {
      if (account) router.replace(accountDestination(account));
      else setFailed(true);
    });
  }, [sessionToken, adoptSession, router]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col justify-center px-6 py-12 text-center">
      {failed || !sessionToken ? (
        <>
          <p className="text-sm font-semibold text-red-700">Sign-in did not complete. Please try again.</p>
          <Link href="/login" className="mt-4 text-sm font-bold text-[#2ec440] hover:underline">
            Back to sign in
          </Link>
        </>
      ) : (
        <p className="text-sm font-semibold text-slate-500">Signing you in…</p>
      )}
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Complete />
    </Suspense>
  );
}
