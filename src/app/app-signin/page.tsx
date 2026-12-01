"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import GoogleAuthButton, { GOOGLE_NO_ACCOUNT_MESSAGE } from "@/components/auth/GoogleAuthButton";
import { useAuth } from "@/lib/auth-context";

/** Where the iOS app hands the session back: the app's Safari sign-in sheet closes when the page goes to this address. Only this
 *  fixed address is ever used, so the page cannot be made to send the session anywhere else. */
const APP_CALLBACK = "huzaestate://signin";

/** Opened by the iOS app in a Safari sign-in sheet (Google refuses to sign anyone in inside an app's own web view). The person signs
 *  in with Google here, exactly as on the website, and the page hands the new session back to the app, which signs itself in with it
 *  (/app-signin/complete). ?mode=signup allows creating an account, as the Sign up page does. */
function AppSignIn() {
  const mode = useSearchParams().get("mode") === "signup" ? "signup" : "signin";
  const { token } = useAuth();
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState("");

  // The session token is in place once the sign-in has been applied: then hand it to the app.
  useEffect(() => {
    // The app's own address (not a page of this site): only a full navigation reaches it.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    if (signedIn && token) window.location.href = `${APP_CALLBACK}?token=${encodeURIComponent(token)}`;
  }, [signedIn, token]);

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-6 py-12">
      <h1 className="text-2xl font-black tracking-tight text-slate-900">{mode === "signup" ? "Sign up with Google" : "Sign in with Google"}</h1>
      <p className="mt-2 text-sm text-slate-500">Choose your Google account. You will go straight back to the HuzaEstate app.</p>

      {signedIn ? (
        <p className="mt-6 text-sm font-semibold text-slate-600">Signed in. Returning to the app…</p>
      ) : (
        <>
          <GoogleAuthButton
            text={mode === "signup" ? "signup_with" : "signin_with"}
            allowCreate={mode === "signup"}
            onSuccess={() => setSignedIn(true)}
            onError={setError}
          />
          {error && (
            <p role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {error === GOOGLE_NO_ACCOUNT_MESSAGE ? "No HuzaEstate account uses this Google account yet. Go back and choose Sign up with Google." : error}
            </p>
          )}
          <a href={`${APP_CALLBACK}?cancelled=1`} className="mt-6 text-center text-sm font-bold text-slate-500 underline hover:text-slate-900">
            Back to the app
          </a>
        </>
      )}
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AppSignIn />
    </Suspense>
  );
}
