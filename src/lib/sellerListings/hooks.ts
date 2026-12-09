"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { PropertyApi } from "@/lib/properties/api";
import type { Property } from "@/lib/properties/types";
import { fetchZillowHome } from "@/lib/zillow/api";
import { homeToProperty, isUsHomeId, US_HOME_PREFIX } from "@/lib/zillow/property";

const PROPERTY_API_URL = process.env.NEXT_PUBLIC_PROPERTY_API_URL || "http://localhost:8081/api/property-service";

const listeners = new Set<() => void>();

/** Call after a create/edit/delete/status change against property-service so every mounted
 *  listings hook refetches instead of showing stale data until the next navigation. */
export function notifyPropertiesChanged() {
  listeners.forEach((listener) => listener());
}

function useRefreshVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return version;
}

export interface PublicListings {
  properties: Property[];
  /** False until the first answer has arrived (or the list was already known from an earlier page), so a page can
   *  show placeholders instead of "no results" while the listings are still on their way. */
  loaded: boolean;
  /** The first load failed and there is nothing to show. Cleared as soon as a load succeeds. */
  failed: boolean;
}

// The last list received, kept while the visitor moves between pages so the next page opens with listings already on
// screen, then refreshes them in the background.
let lastListings: Property[] | null = null;
let lastListingsAt = 0;
const RECHECK_AFTER_MS = 30 * 1000;

/** Public browse set from property-service: published, non-expired listings only. It refreshes every time a page
 *  using it opens, and again when the visitor comes back to a tab they left for more than 30 seconds. */
export function useAllPropertiesState(): PublicListings {
  const [state, setState] = useState<PublicListings>(() => ({ properties: lastListings ?? [], loaded: lastListings !== null, failed: false }));
  const version = useRefreshVersion();

  useEffect(() => {
    let cancelled = false;
    const page = (n: number) =>
      fetch(`${PROPERTY_API_URL}/properties?limit=200&page=${n}`).then((res) => (res.ok ? res.json() : Promise.reject(new Error("failed to load properties"))));
    const load = () =>
      page(1)
        .then(async (data) => {
          let all = data.properties as Property[];
          // The server answers at most 200 listings at a time: show the first 200 at once, then add the rest.
          const pages = Math.ceil((Number(data.total) || 0) / 200);
          if (pages > 1) {
            if (!cancelled) setState({ properties: all, loaded: true, failed: false });
            const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2)));
            const seen = new Set<string>();
            all = [all, ...rest.map((r) => r.properties as Property[])].flat().filter((p) => !seen.has(p.id) && !!seen.add(p.id));
          }
          lastListings = all;
          lastListingsAt = Date.now();
          if (!cancelled) setState({ properties: lastListings, loaded: true, failed: false });
        })
        .catch(() => {
          // Backend unavailable: keep whatever is already on screen, and only report a failure when there is nothing.
          if (!cancelled) setState((current) => (current.loaded ? current : { ...current, failed: true }));
        });
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastListingsAt > RECHECK_AFTER_MS) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [version]);

  return state;
}

/** Same list, for callers that only need the listings. */
export function useAllProperties(): Property[] {
  return useAllPropertiesState().properties;
}

/** The signed-in seller's own listings in every status (published, off-market, archived,
 *  rejected, expired). `loaded` stays false until the first response so callers can tell
 *  "no listings yet" from "still loading". */
export function useMyProperties(): { properties: Property[]; loaded: boolean } {
  const { token, isAuthReady } = useAuth();
  const [state, setState] = useState<{ properties: Property[]; loaded: boolean }>({ properties: [], loaded: false });
  const version = useRefreshVersion();

  useEffect(() => {
    if (!isAuthReady || !token) return;
    let cancelled = false;
    PropertyApi.mine(token).then((result) => {
      if (!cancelled && result.ok) setState({ properties: result.data, loaded: true });
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthReady, token, version]);

  return state;
}

/** One listing by id. Signed-in owners and administrators can also open it while it isn't
 *  public, which the browse list can't show. */
export function useProperty(id: string): { property: Property | null; loading: boolean } {
  const { token, isAuthReady } = useAuth();
  const [state, setState] = useState<{ id: string; property: Property | null } | null>(null);
  const version = useRefreshVersion();

  useEffect(() => {
    if (!isAuthReady) return;
    let cancelled = false;
    if (isUsHomeId(id)) {
      fetchZillowHome(id.slice(US_HOME_PREFIX.length)).then((home) => {
        if (!cancelled) setState({ id, property: home ? homeToProperty(home) : null });
      });
    } else {
      PropertyApi.byId(id, token).then((result) => {
        if (!cancelled) setState({ id, property: result.ok ? result.data : null });
      });
    }
    return () => {
      cancelled = true;
    };
  }, [id, token, isAuthReady, version]);

  return { property: state?.id === id ? state.property : null, loading: !state || state.id !== id };
}
