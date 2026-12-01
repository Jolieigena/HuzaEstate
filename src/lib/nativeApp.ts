"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** True when the site is running inside the HuzaEstate mobile app. The app's web view adds "HuzaEstateApp" to its user agent
 *  (huzaestate-mobile-app/src/config.ts); nothing else does, so the website in a browser, on a phone or a computer, is never
 *  affected by anything gated on this. False while the page is rendered on the server. */
export function useIsNativeApp(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof navigator !== "undefined" && navigator.userAgent.includes("HuzaEstateApp"),
    () => false,
  );
}

/** Google sign-in in the iOS app, through a Safari sign-in sheet (/app-signin). Off until Sign in with Apple is ready: Apple requires
 *  it whenever an app offers Google sign-in (guideline 4.8). Turn on here once the backend has POST /auth/apple. */
export const IOS_GOOGLE_SIGNIN_ENABLED = false;

/** True inside an iOS app build that can open the Safari sign-in sheet (it adds "HuzaEstateWebAuth/1" to its user agent), when the
 *  switch above is on. Older iOS builds never show the button, since they could not act on it. */
export function useIosWebGoogleSignIn(): boolean {
  return useSyncExternalStore(
    subscribe,
    () =>
      IOS_GOOGLE_SIGNIN_ENABLED &&
      typeof navigator !== "undefined" &&
      navigator.userAgent.includes("HuzaEstateWebAuth/1") &&
      !/Android/i.test(navigator.userAgent),
    () => false,
  );
}

/** True inside the HuzaEstate iOS app, on an iPhone or an iPad. The app exists only for iOS and Android, so "the app, but not
 *  Android" is iOS. (On an iPad the app's web view reports a Mac user agent, so looking for "iPhone" or "iPad" is not enough.)
 *  Google sign-in, plans and promotions are not offered there. */
export function useIsNativeIosApp(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof navigator !== "undefined" && navigator.userAgent.includes("HuzaEstateApp") && !/Android/i.test(navigator.userAgent),
    () => false,
  );
}
