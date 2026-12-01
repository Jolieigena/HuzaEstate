"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth, type Account, type AppleCredential } from "@/lib/auth-context";
import { useIosAppleSignIn } from "@/lib/nativeApp";
import { useLanguage } from "@/lib/i18n/language";
import { GOOGLE_NO_ACCOUNT_MESSAGE } from "./GoogleAuthButton";

/** What the iOS app calls back with after Sign in with Apple (see huzaestate-mobile-app/App.tsx). */
interface NativeAppleBridge {
  credential: (credential: AppleCredential) => void;
  fail: (message: string) => void;
  cancel: () => void;
}

declare global {
  interface Window {
    __huzaNativeApple?: NativeAppleBridge;
  }
}

/** The message the sign-in page shows when the Apple ID has no HuzaEstate account yet. */
export const APPLE_NO_ACCOUNT_MESSAGE = "No account found for this Apple ID. Please sign up first.";

interface AppleAuthButtonProps {
  text?: "signin_with" | "signup_with";
  /** Sign-up page: an Apple ID with no account gets one. */
  allowCreate?: boolean;
  /** Read before Apple is opened, so the sign-up page can require its terms checkbox. Return an error message to stop. */
  beforeSubmit?: () => string | null;
  country?: string;
  onSuccess: (account: Account) => void;
  onError: (message: string) => void;
}

/** Sign in with Apple, shown only inside the iOS app (builds that support it). The app runs Apple's own sign-in and hands the result
 *  to the page, which signs in with it through POST /auth/apple. Apple requires this next to Google sign-in (guideline 4.8). */
export default function AppleAuthButton({ text = "signin_with", allowCreate = false, beforeSubmit, country, onSuccess, onError }: AppleAuthButtonProps) {
  const { t } = useLanguage();
  const { loginWithApple } = useAuth();
  const enabled = useIosAppleSignIn();
  const [busy, setBusy] = useState(false);
  const latest = useRef({ loginWithApple, allowCreate, country, onSuccess, onError });
  useEffect(() => {
    latest.current = { loginWithApple, allowCreate, country, onSuccess, onError };
  });

  useEffect(() => {
    if (!enabled) return;
    const bridge: NativeAppleBridge = {
      credential: async (credential) => {
        const current = latest.current;
        const result = await current.loginWithApple(credential, current.allowCreate ? { termsAccepted: true, country: current.country } : {});
        setBusy(false);
        if (result.ok) current.onSuccess(result.account);
        else current.onError("noAccount" in result ? (current.allowCreate ? result.error : GOOGLE_NO_ACCOUNT_MESSAGE) : result.error);
      },
      fail: (message) => {
        setBusy(false);
        latest.current.onError(message);
      },
      cancel: () => setBusy(false),
    };
    window.__huzaNativeApple = bridge;
    return () => {
      if (window.__huzaNativeApple === bridge) delete window.__huzaNativeApple;
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        const blocked = beforeSubmit?.();
        if (blocked) {
          onError(blocked);
          return;
        }
        setBusy(true);
        window.ReactNativeWebView?.postMessage(JSON.stringify({ type: "apple-sign-in" }));
      }}
      className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-black py-3.5 font-bold text-white transition-colors hover:bg-slate-800 disabled:opacity-60"
    >
      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M16.37 1.43c0 1.14-.42 2.2-1.12 2.98-.75.84-1.98 1.49-2.98 1.41-.13-1.1.41-2.24 1.1-2.98.76-.83 2.07-1.45 3-1.41zM20.5 17.2c-.55 1.27-.82 1.84-1.53 2.96-.99 1.56-2.39 3.5-4.12 3.51-1.54.02-1.94-1-4.03-.99-2.09.01-2.53 1.01-4.07.99-1.73-.02-3.05-1.77-4.04-3.33C-.07 15.98-.36 10.9 1.4 8.21c1.25-1.91 3.22-3.03 5.08-3.03 1.89 0 3.08 1.04 4.64 1.04 1.52 0 2.44-1.04 4.63-1.04 1.65 0 3.4.9 4.65 2.45-4.09 2.24-3.42 8.08.1 9.57z" />
      </svg>
      {t(text === "signup_with" ? "Sign up with Apple" : "Sign in with Apple")}
    </button>
  );
}
