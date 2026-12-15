"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useIsNativeIosApp } from "@/lib/nativeApp";

/** What the iOS app shows in place of the seller and owner areas (posting, the owner dashboard, becoming a seller). The iOS app is for
 *  browsing, messaging, the shop and the design tools; the owner tools and the posting plans are not part of it. Neutral on purpose:
 *  it does not say where to buy anything (App Store guideline 3.1.1). */
export default function OwnerToolsNotice({ message = "Owner and seller tools are not available in the app." }: { message?: string }) {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 py-16 text-center">
      <h1 className="text-2xl font-black tracking-tight text-slate-900">Not available in the app</h1>
      <p className="mt-3 text-sm text-slate-500">{message}</p>
      <Link href="/properties" className="mt-8 flex min-h-11 w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-bold text-white shadow-lg transition-colors hover:bg-[#2ec440]">
        Browse properties
      </Link>
    </main>
  );
}

/** Shows the notice instead of its children inside the iOS app; everywhere else the children as they are. */
export function IosOwnerGate({ children, message }: { children: ReactNode; message?: string }) {
  const iosApp = useIsNativeIosApp();
  return iosApp ? <OwnerToolsNotice message={message} /> : <>{children}</>;
}
