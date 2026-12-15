"use client";

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import PropertyCard from '@/components/PropertyCard';
import ZillowListings, { type UsHomes } from '@/components/ZillowListings';
import { useCallback } from 'react';
import { PropertyGridSkeleton } from '@/components/PropertyCardSkeleton';
import AISearchCard from '@/components/AISearchCard';
import { notifyPropertiesChanged, useAllPropertiesState } from '@/lib/sellerListings/hooks';
import type { AIPropertyFilters } from '@/app/api/ai-property-search/route';
import type { Property } from '@/lib/properties/types';
import { CONTINENTS, COUNTRY_OPTIONS, continentOf, getPropertyCountry, type Continent } from '@/lib/countries';
import CurrencyChips from '@/components/CurrencyChips';
import { useIsNativeApp } from '@/lib/nativeApp';
import { useIsSmallScreen } from '@/lib/useIsSmallScreen';
import { totalPriceOf } from '@/lib/properties/price';
import { installmentsOf } from '@/lib/properties/paymentOptions';
import FormattedNumberInput, { withCommas } from '@/components/shared/FormattedNumberInput';
import { useDisplayCurrency } from '@/lib/currency/display';
import { useCurrentCountry } from '@/lib/geo/useCurrentCountry';
import { AMENITY_OPTIONS, PROPERTY_TYPE_OPTIONS as TYPE_OPTIONS } from '@/lib/properties/types';
import { useMenu } from '@/lib/menus/menus';
import { isPromotedNow } from '@/lib/promotion/types';
import { useSavedSearchActions, useSavedSearches } from '@/lib/savedSearches/hooks';
import type { SavedSearchCriteria } from '@/lib/savedSearches/types';
import { useToast } from '@/lib/toast-context';
import LanguagePicker from '@/components/LanguagePicker';

type SortOption = 'default' | 'price-asc' | 'price-desc' | 'largest';

const SORT_LABELS: Record<SortOption, string> = {
  default: 'Homes for You',
  'price-asc': 'Price: Low to High',
  'price-desc': 'Price: High to Low',
  largest: 'Largest',
};


// ─── helpers ─────────────────────────────────────────────────────────────────

function titleCase(text: string) {
  return text.replace(/\S+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1));
}

// Status is a free-text input (with a SuggestInput list of suggestions) rather
// than a closed <select> dropdown, so typing something close ("renting",
// "flat") still resolves — see STATUS_OPTIONS for what's suggested. An unrecognized value just means "no filter"
// rather than zeroing out the results.
function parseStatusInput(text: string): 'all' | 'sale' | 'rent' {
  const t = text.trim().toLowerCase();
  if (!t) return 'all';
  if (/rent/.test(t)) return 'rent';
  if (/sale|buy|sell/.test(t)) return 'sale';
  return 'all';
}

function parseMinNumberInput(text: string): number | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const n = parseInt(t, 10);
  return Number.isNaN(n) ? undefined : n;
}

// Free-text pill input with a white suggestion list. Replaces a native
// <datalist>, whose popup is browser-rendered (dark on some platforms) and
// can't be styled to match the other filter panels.
function SuggestInput({ value, onChange, options, placeholder, widthClass, clearLabel, showChevron }: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder: string;
  widthClass: string;
  clearLabel: string;
  showChevron?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const q = value.trim().toLowerCase();
  const exact = options.some((o) => o.toLowerCase() === q);
  const matches = !q || exact ? options : options.filter((o) => o.toLowerCase().includes(q));
  return (
    <div className="relative grow">
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
        className={`${widthClass} bg-white border border-slate-200 rounded-full pl-5 pr-8 py-2.5 font-medium text-[14px] text-slate-700 placeholder:text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 shadow-sm transition-all`}
      />
      {value ? (
        <button onClick={() => onChange('')} aria-label={clearLabel} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      ) : showChevron ? (
        <svg className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
      ) : null}
      {open && matches.length > 0 && (
        <div className="absolute left-0 top-full mt-2 min-w-full w-48 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 z-50 max-h-64 overflow-y-auto">
          {matches.map((o) => (
            <button
              key={o}
              // mousedown (not click) so the input's blur doesn't close the list first
              onMouseDown={(e) => { e.preventDefault(); onChange(o); setOpen(false); }}
              className={`w-full text-left px-3 py-2 rounded-lg font-medium text-[14px] transition-colors ${o.toLowerCase() === q ? 'bg-slate-50 text-[#2ec440]' : 'text-slate-700 hover:bg-slate-50'}`}
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const STATUS_OPTIONS = ['For Sale', 'For Rent'];

// ─── filters kept for the Back button ─────────────────────────────────────────

// Opening a home and coming Back used to show the list with every filter cleared, because the page starts again from nothing.
// The filters are kept for the tab (sessionStorage) and put back only when the visitor arrives by going Back/Forward, which
// fires "popstate" just before the page is shown. Opening the list from a menu or link still starts clean.
const FILTERS_KEY = 'huzaestate.propertyFilters';
const SCROLL_KEY = 'huzaestate.propertyScroll';
let lastPopAt = 0;
// What was kept, read at the moment of going Back, before the page starts again and saves its own empty filters over it.
let poppedFilters: string | null = null;
let poppedScroll = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    lastPopAt = Date.now();
    try {
      poppedFilters = window.sessionStorage.getItem(FILTERS_KEY);
      poppedScroll = Number(window.sessionStorage.getItem(SCROLL_KEY)) || 0;
    } catch { poppedFilters = null; poppedScroll = 0; }
  });
}

// ─── main page ────────────────────────────────────────────────────────────────

function PropertiesContent() {
  const searchParams = useSearchParams();
  const money = useDisplayCurrency();
  // Price filters are typed and shown in the currency the buyer sees prices in (US dollars until that is known).
  const priceCode = money.currency ?? 'USD';
  const priceSign = priceCode === 'USD' ? '$' : `${priceCode} `;
  const priceBrackets = [['Any Price', '', ''], ...([[0, 100000], [100000, 300000], [300000, 500000], [500000, 0]] as const).map(([lo, hi]) => {
    const edge = (usd: number) => Number(money.convert(usd, 'USD').toPrecision(2));
    const f = (n: number) => money.format(n, priceCode);
    const mn = lo ? String(edge(lo)) : '';
    const mx = hi ? String(edge(hi)) : '';
    return [!lo ? `Under ${f(edge(hi))}` : !hi ? `Over ${f(edge(lo))}` : `${f(edge(lo))} – ${f(edge(hi))}`, mn, mx];
  })];
  const [searchTerm, setSearchTerm] = useState(searchParams.get('q') ?? '');
  const [statusInput, setStatusInput] = useState(searchParams.get('type') === 'rent' ? 'For Rent' : searchParams.get('type') === 'sale' ? 'For Sale' : '');
  // Checklist of labels (see TYPE_OPTIONS), not a typeable field — so a buyer
  // can match "Villa" and "Land" at once, and multiple synonyms of the same
  // underlying bucket (e.g. "House" and "Townhouse") stay separately tickable.
  const [selectedTypeLabels, setSelectedTypeLabels] = useState<string[]>([]);
  // The types the administrator chose in Settings (shown, named and ordered). A selection is kept by the type's own name, whatever it is called here.
  const typeChoices = useMenu('property-types', TYPE_OPTIONS.map((o) => ({ ...o, key: o.label })));
  const [isTypeOpen, setIsTypeOpen] = useState(false);
  const typeButtonRef = useRef<HTMLButtonElement>(null);
  const [typePanelPos, setTypePanelPos] = useState<{ top: number; left: number } | null>(null);
  function toggleTypeLabel(label: string) {
    setSelectedTypeLabels((prev) => prev.includes(label) ? prev.filter((v) => v !== label) : [...prev, label]);
  }
  const selectedTypeBuckets = new Set(
    selectedTypeLabels.map((label) => TYPE_OPTIONS.find((o) => o.label === label)?.bucket).filter((b): b is 'house' | 'apartment' | 'land' | 'commercial' => Boolean(b))
  );
  const [bedsInput, setBedsInput] = useState('');
  const [bathsInput, setBathsInput] = useState('');
  const [isPriceOpen, setIsPriceOpen] = useState(false);
  const [customMinPrice, setCustomMinPrice] = useState('');
  const [customMaxPrice, setCustomMaxPrice] = useState('');
  // The Price panel renders as a position:fixed panel (see openPanel below)
  // computed from its trigger's bounding rect, rather than being absolutely
  // positioned inline — that's what keeps it from getting clipped or
  // drifting off-screen if the pills row wraps or the page scrolls.
  const priceButtonRef = useRef<HTMLButtonElement>(null);
  const [pricePanelPos, setPricePanelPos] = useState<{ top: number; left: number } | null>(null);
  const [isAreaOpen, setIsAreaOpen] = useState(false);
  const areaButtonRef = useRef<HTMLButtonElement>(null);
  const [areaPanelPos, setAreaPanelPos] = useState<{ top: number; left: number } | null>(null);
  const [isBedsOpen, setIsBedsOpen] = useState(false);
  const bedsButtonRef = useRef<HTMLButtonElement>(null);
  const [bedsPanelPos, setBedsPanelPos] = useState<{ top: number; left: number } | null>(null);
  const [isBathsOpen, setIsBathsOpen] = useState(false);
  const bathsButtonRef = useRef<HTMLButtonElement>(null);
  const [bathsPanelPos, setBathsPanelPos] = useState<{ top: number; left: number } | null>(null);
  const [isAmenitiesOpen, setIsAmenitiesOpen] = useState(false);
  const amenitiesButtonRef = useRef<HTMLButtonElement>(null);
  const [amenitiesPanelPos, setAmenitiesPanelPos] = useState<{ top: number; left: number } | null>(null);
  const [minSqm, setMinSqm] = useState('');
  const [maxSqm, setMaxSqm] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  // Multiple countries can be picked at once (see the checklist panel below)
  // instead of the old single free-text field, which silently matched
  // nothing when someone typed a city ("london") instead of a country name.
  // Seeded from the visitor's detected country, see useCurrentCountry.ts.
  // Starts empty (matching SSR, which has no localStorage) and is filled in
  // by the effect further down.
  const [selectedCountryCodes, setSelectedCountryCodes] = useState<string[]>([]);
  const [isCountryOpen, setIsCountryOpen] = useState(false);
  const countryButtonRef = useRef<HTMLButtonElement>(null);
  const [countryPanelPos, setCountryPanelPos] = useState<{ top: number; left: number } | null>(null);
  const [countrySearch, setCountrySearch] = useState('');
  // A whole region (Africa, Europe...) instead of picking countries one by one. Picking one clears the country choice, so the
  // two never contradict each other.
  const [region, setRegion] = useState<Continent | ''>('');
  // In the mobile app the filters live in a sheet opened from a button beside the search box, instead of a wall of pills.
  const isApp = useIsNativeApp();
  // On a phone, in the app or in a browser, the filters are a sheet opened from a button beside the search box.
  const isSmallScreen = useIsSmallScreen();
  const sheet = isApp || isSmallScreen;
  const [sheetOpen, setSheetOpen] = useState(false);
  useEffect(() => {
    if (!sheet || !sheetOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [sheet, sheetOpen]);
  const [isRegionOpen, setIsRegionOpen] = useState(false);
  const regionButtonRef = useRef<HTMLButtonElement>(null);
  const [regionPanelPos, setRegionPanelPos] = useState<{ top: number; left: number } | null>(null);
  // Set once the visitor changes the Country filter themselves (or clears the filters): from then on their choice stands and a
  // later detection result does not replace it.
  const countryTouched = useRef(false);
  // How many US homes the section under the listings is showing (0 when it is not shown), so the page can count them and leave out its empty box.
  const [usHomes, setUsHomes] = useState<UsHomes>('off');
  const [citySlot, setCitySlot] = useState<HTMLElement | null>(null);
  const onUsHomes = useCallback((state: UsHomes) => setUsHomes(state), []);
  const usCount = typeof usHomes === 'number' ? usHomes : 0;
  function chooseRegion(next: Continent | '') {
    countryTouched.current = true;
    setRegion(next);
    setSelectedCountryCodes([]);
    setIsRegionOpen(false);
  }
  function toggleCountry(code: string) {
    countryTouched.current = true;
    setSelectedCountryCodes((prev) => prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]);
  }

  const filterType = parseStatusInput(statusInput);

  const [aiFilters, setAiFilters] = useState<AIPropertyFilters | null>(null);
  const [isDreamOpen, setIsDreamOpen] = useState(false);
  const [dreamVisible, setDreamVisible] = useState(false);

  function openDreamPanel() {
    setIsDreamOpen(true);
    requestAnimationFrame(() => setDreamVisible(true));
  }
  function closeDreamPanel() {
    setDreamVisible(false);
    setTimeout(() => setIsDreamOpen(false), 300); // wait for slide-out animation
  }

  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [isSortOpen, setIsSortOpen] = useState(false);
  const savedSearches = useSavedSearches();
  const savedSearchActions = useSavedSearchActions();
  const [isSavedOpen, setIsSavedOpen] = useState(false);
  const { showToast } = useToast();
  // Buyers already see the "Top Pick" badge on a promoted card (see PropertyCard.tsx) — this
  // just lets them narrow the grid to only those, without ever calling them "promoted"
  // anywhere in the UI.
  const [topPicksOnly, setTopPicksOnly] = useState(false);
  const [installmentsOnly, setInstallmentsOnly] = useState(false);

  // Reset URL-backed fields during navigation, before rendering stale results.
  const query = searchParams.toString();
  const [previousQuery, setPreviousQuery] = useState(query);
  if (query !== previousQuery) {
    setPreviousQuery(query);
    const urlType = searchParams.get('type');
    setStatusInput(urlType === 'rent' ? 'For Rent' : urlType === 'sale' ? 'For Sale' : '');
    setSearchTerm(searchParams.get('q') ?? '');
  }

  // Defaults the Country filter to the country the visitor is in now (see useCurrentCountry) instead of leaving it on "Any
  // Country", when that country has listings (the effect after the listings load). It follows the detection result until the
  // visitor picks or clears a country themselves, so an earlier remembered answer is replaced when a fresh lookup says otherwise.
  const currentCountry = useCurrentCountry();

  function closeAllPanels() {
    setIsPriceOpen(false); setIsAreaOpen(false); setIsBedsOpen(false); setIsBathsOpen(false);
    setIsAmenitiesOpen(false); setIsCountryOpen(false); setIsTypeOpen(false); setIsRegionOpen(false);
  }

  // A fixed-position panel doesn't track its trigger on scroll, so close it
  // the moment any scrolling happens rather than letting it drift away from
  // the button. Scrolls that happen *inside* a panel (e.g. the country list)
  // are ignored so the panel's own content stays scrollable.
  useEffect(() => {
    if (!isPriceOpen && !isAreaOpen && !isBedsOpen && !isBathsOpen && !isAmenitiesOpen && !isCountryOpen && !isTypeOpen && !isRegionOpen) return;
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-filter-panel]')) return;
      closeAllPanels();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [isPriceOpen, isAreaOpen, isBedsOpen, isBathsOpen, isAmenitiesOpen, isCountryOpen, isTypeOpen, isRegionOpen]);

  // Any click that lands outside every open panel and outside the pill that
  // triggers it closes all of them — panels no longer have their own Apply
  // button to dismiss themselves with, since every choice inside now takes
  // effect immediately.
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Element;
      if (target.closest('[data-filter-panel]') || target.closest('[data-filter-trigger]')) return;
      closeAllPanels();
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function openPanel(buttonRef: React.RefObject<HTMLButtonElement | null>, panelWidth: number, setPos: (pos: { top: number; left: number }) => void, open: () => void) {
    closeAllPanels();
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const left = Math.min(Math.max(16, rect.left), window.innerWidth - panelWidth - 16);
      setPos({ top: rect.bottom + 8, left });
    }
    open();
  }

  // The checkbox list and the free-text field both just read/write the same
  // comma-separated keywordsInput string, so ticking "Pool" and typing
  // "rooftop" combine into one filter instead of being two separate ones.
  const selectedAmenities = keywordsInput.split(',').map((s) => s.trim()).filter(Boolean);
  function toggleAmenity(label: string) {
    const has = selectedAmenities.some((k) => k.toLowerCase() === label.toLowerCase());
    const next = has
      ? selectedAmenities.filter((k) => k.toLowerCase() !== label.toLowerCase())
      : [...selectedAmenities, label];
    setKeywordsInput(next.join(', '));
  }

  const { properties: visibleProperties, loaded: listingsLoaded, failed: listingsFailed } = useAllPropertiesState();

  // The visitor's country is the starting filter only when it has listings: with none there, the filter starts on all countries
  // so the page is not empty. A country the visitor picks themselves is never changed.
  useEffect(() => {
    if (!currentCountry || countryTouched.current || !listingsLoaded) return;
    const hasListings = visibleProperties.some((p) => getPropertyCountry(p).code === currentCountry.code);
    setSelectedCountryCodes(hasListings ? [currentCountry.code] : []);
  }, [currentCountry, listingsLoaded, visibleProperties]);

  // Put the filters (and the place in the list) back when the visitor came Back from a home. Before the saving effect below, so
  // the first save of a page that opens fresh does not hide what was kept.
  const pendingScroll = useRef<number | null>(null);
  useEffect(() => {
    if (Date.now() - lastPopAt > 5000) return;
    try {
      const raw = poppedFilters;
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.query !== query) return;
      /* eslint-disable react-hooks/set-state-in-effect -- the page has to start with the same empty filters as the server render, so the kept ones are put back once it is on screen */
      setSearchTerm(s.searchTerm ?? ''); setStatusInput(s.statusInput ?? ''); setSelectedTypeLabels(s.selectedTypeLabels ?? []);
      setBedsInput(s.bedsInput ?? ''); setBathsInput(s.bathsInput ?? ''); setCustomMinPrice(s.customMinPrice ?? ''); setCustomMaxPrice(s.customMaxPrice ?? '');
      setMinSqm(s.minSqm ?? ''); setMaxSqm(s.maxSqm ?? ''); setCityInput(s.cityInput ?? ''); setKeywordsInput(s.keywordsInput ?? '');
      setSelectedCountryCodes(s.selectedCountryCodes ?? []); setRegion(s.region ?? ''); setAiFilters(s.aiFilters ?? null);
      setSortBy(s.sortBy ?? 'default'); setTopPicksOnly(!!s.topPicksOnly); setInstallmentsOnly(!!s.installmentsOnly);
      if (s.countryTouched) countryTouched.current = true;
      const y = poppedScroll;
      /* eslint-enable react-hooks/set-state-in-effect */
      if (y > 0) pendingScroll.current = y;
    } catch { /* an unreadable copy is the same as none */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(FILTERS_KEY, JSON.stringify({
        query, searchTerm, statusInput, selectedTypeLabels, bedsInput, bathsInput, customMinPrice, customMaxPrice, minSqm, maxSqm,
        cityInput, keywordsInput, selectedCountryCodes, region, aiFilters, sortBy, topPicksOnly, installmentsOnly, countryTouched: countryTouched.current,
      }));
    } catch { /* storage full or blocked: the filters just are not kept */ }
  }, [query, searchTerm, statusInput, selectedTypeLabels, bedsInput, bathsInput, customMinPrice, customMaxPrice, minSqm, maxSqm,
    cityInput, keywordsInput, selectedCountryCodes, region, aiFilters, sortBy, topPicksOnly, installmentsOnly]);

  // Remember how far down the list the visitor is, and return there once the listings are back on the page.
  useEffect(() => {
    let frame = 0;
    const save = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { try { window.sessionStorage.setItem(SCROLL_KEY, String(Math.round(window.scrollY))); } catch { /* ignore */ } });
    };
    window.addEventListener('scroll', save, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', save); };
  }, []);
  useEffect(() => {
    if (pendingScroll.current === null || !listingsLoaded) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
  }, [listingsLoaded, visibleProperties]);

  // The same test for our own listings and for the US homes shown under them, so every filter applies to both.
  const matchesFilters = (p: Property): boolean => {
    const propCountryName = getPropertyCountry(p).name;
    const searchLower = searchTerm.toLowerCase();
    const propText = `${p.title} ${p.location} ${p.city} ${p.propertyType} ${propCountryName}`.toLowerCase();
    const searchTokens = searchLower.split(/[\s,]+/).filter(Boolean);
    const matchesSearch = searchTokens.length === 0 || searchTokens.every(token => propText.includes(token));
    const matchesType = filterType === 'all' || p.type === filterType;
    const matchesPropType = selectedTypeBuckets.size === 0 || selectedTypeBuckets.has(p.propertyType);
    let matchesPrice = true;
    if (customMinPrice) matchesPrice = matchesPrice && money.convert(totalPriceOf(p), p.currency) >= Number(customMinPrice);
    if (customMaxPrice) matchesPrice = matchesPrice && money.convert(totalPriceOf(p), p.currency) <= Number(customMaxPrice);
    const minBeds = parseMinNumberInput(bedsInput);
    const matchesBeds = minBeds === undefined || p.bedrooms >= minBeds;
    const minBaths = parseMinNumberInput(bathsInput);
    const matchesBaths = minBaths === undefined || p.bathrooms >= minBaths;
    let matchesSqm = true;
    if (minSqm) matchesSqm = matchesSqm && p.sqm >= Number(minSqm);
    if (maxSqm) matchesSqm = matchesSqm && p.sqm <= Number(maxSqm);
    let matchesCity = true;
    if (cityInput.trim()) {
      const cityTokens = cityInput.toLowerCase().split(/[\s,]+/).filter(Boolean);
      const cityPropText = `${p.location} ${p.city} ${propCountryName}`.toLowerCase();
      matchesCity = cityTokens.every((token) => cityPropText.includes(token));
    }
    let matchesKeywords = true;
    if (keywordsInput.trim()) {
      const kws = keywordsInput.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
      // Structured amenities (ticked on post-property/EditPropertyModal) plus
      // free-text title/description, so a listing that ticked "Pool" matches
      // even if the word never appears in its description.
      const keywordHay = `${p.title} ${p.description} ${(p.amenities ?? []).join(' ')}`.toLowerCase();
      matchesKeywords = kws.length === 0 || kws.some((kw) => keywordHay.includes(kw));
    }
    const matchesCountry = (selectedCountryCodes.length === 0 || selectedCountryCodes.includes(getPropertyCountry(p).code)) && (!region || continentOf(getPropertyCountry(p).code) === region);
    let matchesAi = true;
    if (aiFilters) {
      if (aiFilters.type && aiFilters.type !== 'all') matchesAi = matchesAi && p.type === aiFilters.type;
      if (aiFilters.propertyType && aiFilters.propertyType !== 'all') matchesAi = matchesAi && p.propertyType === aiFilters.propertyType;
      if (aiFilters.minBedrooms !== undefined) matchesAi = matchesAi && p.bedrooms >= aiFilters.minBedrooms;
      if (aiFilters.maxBedrooms !== undefined) matchesAi = matchesAi && p.bedrooms <= aiFilters.maxBedrooms;
      if (aiFilters.minPrice !== undefined) matchesAi = matchesAi && money.toUsd(totalPriceOf(p), p.currency) >= aiFilters.minPrice;
      if (aiFilters.maxPrice !== undefined) matchesAi = matchesAi && money.toUsd(totalPriceOf(p), p.currency) <= aiFilters.maxPrice;
      if (aiFilters.minSqm !== undefined) matchesAi = matchesAi && p.sqm >= aiFilters.minSqm;
      if (aiFilters.maxSqm !== undefined) matchesAi = matchesAi && p.sqm <= aiFilters.maxSqm;
      if (aiFilters.city) {
        const cityTokens = aiFilters.city.toLowerCase().split(/[\s,]+/).filter(Boolean);
        const aiPropText = `${p.location} ${p.city} ${propCountryName}`.toLowerCase();
        matchesAi = matchesAi && cityTokens.every((token) => aiPropText.includes(token));
      }
      if (aiFilters.keywords?.length) {
        const hay = `${p.title} ${p.description} ${(p.amenities ?? []).join(' ')}`.toLowerCase();
        matchesAi = matchesAi && aiFilters.keywords.some((kw) => hay.includes(kw));
      }
    }
    const matchesTopPicks = !topPicksOnly || isPromotedNow(p);
    const matchesInstallments = !installmentsOnly || !!installmentsOf(p);
    return matchesSearch && matchesType && matchesPropType && matchesPrice && matchesBeds && matchesBaths && matchesSqm && matchesCity && matchesKeywords && matchesCountry && matchesAi && matchesTopPicks && matchesInstallments;
  };
  const compareProperties = (a: Property, b: Property): number => {
    // Listings a seller paid to promote (see lib/promotion) always lead the
    // first row, the same "boosted ads always come first" convention
    // marketplaces like Property24/Jiji/Lamudi use — the chosen sort order
    // below only decides ranking within each of the two groups.
    const aPromoted = isPromotedNow(a);
    const bPromoted = isPromotedNow(b);
    if (aPromoted !== bPromoted) return aPromoted ? -1 : 1;
    if (sortBy === 'price-asc') return money.toUsd(totalPriceOf(a), a.currency) - money.toUsd(totalPriceOf(b), b.currency);
    if (sortBy === 'price-desc') return money.toUsd(totalPriceOf(b), b.currency) - money.toUsd(totalPriceOf(a), a.currency);
    if (sortBy === 'largest') return b.sqm - a.sqm;
    return 0;
  };
  const filteredProperties = visibleProperties.filter(matchesFilters).sort(compareProperties);

  // The heading follows whatever the visitor is looking for instead of a fixed place name.
  const selectedCountryNames = COUNTRY_OPTIONS.filter((c) => selectedCountryCodes.includes(c.code)).map((c) => c.name);
  const countryLabel = selectedCountryNames.length === 1 ? selectedCountryNames[0] : selectedCountryNames.length > 1 ? `${selectedCountryNames.length} countries` : '';
  const placeParts = [searchTerm.trim() ? titleCase(searchTerm.trim()) : titleCase(cityInput.trim()), countryLabel].filter(Boolean);
  const heading = placeParts.length
    ? placeParts.join(', ')
    : filterType === 'sale' ? 'Homes for sale' : filterType === 'rent' ? 'Homes for rent' : 'All properties';

  const activeFilterCount = [
    filterType !== 'all', selectedTypeLabels.length > 0, !!(customMinPrice || customMaxPrice), !!bedsInput, !!bathsInput,
    !!(minSqm || maxSqm), !!cityInput.trim(), selectedAmenities.length > 0 || !!keywordsInput.trim(), !!region, topPicksOnly, installmentsOnly,
  ].filter(Boolean).length;

  function clearAll() {
    setSearchTerm(''); setStatusInput(''); setSelectedTypeLabels([]);
    setCustomMinPrice(''); setCustomMaxPrice(''); setBedsInput(''); setBathsInput('');
    setMinSqm(''); setMaxSqm(''); setCityInput(''); setKeywordsInput(''); countryTouched.current = true; setSelectedCountryCodes([]); setRegion(''); setAiFilters(null);
    setTopPicksOnly(false); setInstallmentsOnly(false);
  }

  async function toggleSearchAlerts(id: string, on: boolean) {
    const result = await savedSearchActions.setAlerts(id, on);
    if (result === 'signin') showToast('Sign in to get alerts for new homes.', 'error');
    else if (!result) showToast('Could not change the alert. Please try again.', 'error');
    else showToast(on ? "Alert on. We'll tell you when a new home matches." : 'Alert off.');
  }

  function saveCurrentSearch() {
    const criteria: SavedSearchCriteria = {
      searchTerm,
      filterType,
      propertyTypeFilter: selectedTypeLabels.length ? selectedTypeLabels.join(', ') : 'all',
      propertyTypes: Array.from(selectedTypeBuckets),
      minPrice: customMinPrice,
      maxPrice: customMaxPrice,
      bedsFilter: bedsInput,
      bathsFilter: bathsInput,
      minSqm,
      maxSqm,
      city: cityInput,
      keywords: keywordsInput,
    };
    const outcome = savedSearchActions.save(criteria, priceCode);
    if (outcome === 'saved') showToast(savedSearchActions.signedIn ? "Search saved. We'll tell you when a new home matches." : 'Search saved.');
    else if (outcome === 'duplicate') showToast("You've already saved this search.");
    else showToast('Add a filter first to save a search.', 'error');
  }

  // Restores every filter a saved search captured — everything saveCurrentSearch wrote above,
  // in reverse. Country/Top Picks/sort aren't part of SavedSearchCriteria (it predates them),
  // so a saved search doesn't touch those three; they stay whatever the visitor already has set.
  function applySavedSearch(criteria: SavedSearchCriteria) {
    setSearchTerm(criteria.searchTerm);
    setStatusInput(criteria.filterType === 'rent' ? 'For Rent' : criteria.filterType === 'sale' ? 'For Sale' : '');
    setSelectedTypeLabels(criteria.propertyTypeFilter === 'all' || !criteria.propertyTypeFilter ? [] : criteria.propertyTypeFilter.split(', ').filter(Boolean));
    setCustomMinPrice(criteria.minPrice);
    setCustomMaxPrice(criteria.maxPrice);
    setBedsInput(criteria.bedsFilter);
    setBathsInput(criteria.bathsFilter);
    setMinSqm(criteria.minSqm);
    setMaxSqm(criteria.maxSqm);
    setCityInput(criteria.city);
    setKeywordsInput(criteria.keywords);
    setIsSavedOpen(false);
  }

  return (
    <div className="w-full bg-[#f8fafc] pt-4 pb-0 flex flex-col min-h-screen">
      <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 md:px-8 flex-shrink-0">

        {/* ── Filter bar ─────────────────────────────────────────────────── */}
        <div className="pb-3 pt-2 border-b border-slate-100 mb-2">
          {/* Search box and every filter share one flex-wrap flow (not nested
              in a separate row) so wrapping fills each line to the container's
              actual full width instead of leaving a trailing gap and wrapping
              early. */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className={sheet ? 'relative min-w-0 flex-1' : 'relative w-full sm:w-[280px] sm:grow'}>
              <svg className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
              <input type="text" placeholder="City, district or country" className="w-full pl-11 pr-4 py-2.5 bg-white/60 border border-transparent rounded-full focus:outline-none focus:bg-white focus:ring-1 focus:ring-slate-200 transition-all text-slate-900 placeholder:text-slate-500 font-medium text-[15px] shadow-sm" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
            </div>

              {sheet && (
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  aria-label={activeFilterCount ? `Filters, ${activeFilterCount} active` : 'Filters'}
                  className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#2ec440]/40 bg-[#2ec440]/10 text-[#219b31] shadow-sm transition-colors active:bg-[#2ec440]/20"
                >
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
                    <circle cx="16" cy="6" r="2" strokeWidth="2" />
                    <circle cx="10" cy="12" r="2" strokeWidth="2" />
                    <circle cx="18" cy="18" r="2" strokeWidth="2" />
                  </svg>
                  {activeFilterCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#2ec440] px-1 text-[11px] font-bold text-white">{activeFilterCount}</span>
                  )}
                </button>
              )}

              {/* In the app the filters below are a sheet; on the website this wrapper adds nothing to the layout. */}
              <div className={sheet ? (sheetOpen ? 'fixed inset-0 z-[60] flex items-end' : 'hidden') : 'contents'}>
                {sheet && <div className="absolute inset-0 bg-slate-900/40" onClick={() => { closeAllPanels(); setSheetOpen(false); }} aria-hidden="true" />}
                <div className={sheet ? 'relative flex max-h-[88dvh] w-full flex-col rounded-t-3xl bg-white shadow-2xl' : 'contents'}>
                  {sheet && (
                    <div className="flex items-center justify-between px-5 pb-3 pt-5">
                      <h2 className="text-lg font-bold text-slate-900">Filters</h2>
                      <button type="button" onClick={() => { closeAllPanels(); setSheetOpen(false); }} aria-label="Close filters" className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                  )}
                  <div className={sheet ? 'flex flex-wrap items-center gap-2 overflow-y-auto px-5 pb-4' : 'contents'}>

              {/* Status — typeable, with suggestions so "renting"/"buy" etc still resolve */}
              <SuggestInput value={statusInput} onChange={setStatusInput} options={STATUS_OPTIONS} placeholder="Any Status" widthClass="w-full min-w-[150px]" clearLabel="Clear status" showChevron />

              {/* Price */}
              <div className="relative grow">
                <button
                  ref={priceButtonRef}
                  data-filter-trigger
                  onClick={() => (isPriceOpen ? setIsPriceOpen(false) : openPanel(priceButtonRef, 320, setPricePanelPos, () => setIsPriceOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {customMinPrice || customMaxPrice ? `Price: ${priceSign}${withCommas(customMinPrice) || '0'} – ${priceSign}${withCommas(customMaxPrice) || 'Any'}` : `Any Price${money.currency ? ` (${money.currency})` : ''}`}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isPriceOpen && pricePanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: pricePanelPos.top, left: pricePanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-80">
                    <div className="px-2 mb-3"><CurrencyChips onChange={() => { setCustomMinPrice(''); setCustomMaxPrice(''); }} /></div>
                    <div className="w-full h-px bg-slate-100 mb-3" />
                    <h3 className="font-bold text-slate-900 mb-2 px-2 text-[15px]">Price Range</h3>
                    <div className="flex flex-col gap-0.5 mb-4">
                      {priceBrackets.map(([l,mn,mx])=>(
                        <button key={l} onClick={()=>{setCustomMinPrice(mn);setCustomMaxPrice(mx);setIsPriceOpen(false);}} className="text-left px-3 py-2 hover:bg-slate-50 rounded-lg text-slate-700 font-medium text-[14px] transition-colors">{l}</button>
                      ))}
                    </div>
                    <div className="w-full h-px bg-slate-100 mb-4" />
                    <h4 className="font-bold text-slate-900 mb-2 px-2 text-[13px] uppercase tracking-wider">Custom</h4>
                    <div className="flex items-center gap-3 px-2">
                      <div className="flex-1 relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-medium text-[12px]">{priceCode === 'USD' ? '$' : priceCode}</span><FormattedNumberInput placeholder="Min" value={customMinPrice} onChange={setCustomMinPrice} className="w-full pl-12 pr-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]" /></div>
                      <span className="text-slate-400 font-medium">–</span>
                      <div className="flex-1 relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-medium text-[12px]">{priceCode === 'USD' ? '$' : priceCode}</span><FormattedNumberInput placeholder="Max" value={customMaxPrice} onChange={setCustomMaxPrice} className="w-full pl-12 pr-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]" /></div>
                    </div>
                  </div>
                )}
              </div>

              {/* Beds — dropdown with quick presets plus a custom number input the
                  user can type any value into, same pattern as Price/Area Size. */}
              <div className="relative grow">
                <button
                  ref={bedsButtonRef}
                  data-filter-trigger
                  onClick={() => (isBedsOpen ? setIsBedsOpen(false) : openPanel(bedsButtonRef, 220, setBedsPanelPos, () => setIsBedsOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {bedsInput ? `${bedsInput}+ Beds` : 'Any Beds'}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isBedsOpen && bedsPanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: bedsPanelPos.top, left: bedsPanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-56">
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {['1', '2', '3', '4', '5'].map((n) => (
                        <button key={n} onClick={() => { setBedsInput(n); setIsBedsOpen(false); }} className={`px-3 py-1.5 rounded-lg text-[13px] font-semibold border transition-colors ${bedsInput === n ? 'bg-[#2ec440] text-white border-[#2ec440]' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                          {n}+
                        </button>
                      ))}
                    </div>
                    <div className="w-full h-px bg-slate-100 mb-3" />
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Custom</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Type any number"
                      value={bedsInput}
                      onChange={(e) => setBedsInput(e.target.value.replace(/[^\d]/g, ''))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]"
                    />
                  </div>
                )}
              </div>

              {/* Baths — same dropdown + custom-number pattern as Beds */}
              <div className="relative grow">
                <button
                  ref={bathsButtonRef}
                  data-filter-trigger
                  onClick={() => (isBathsOpen ? setIsBathsOpen(false) : openPanel(bathsButtonRef, 220, setBathsPanelPos, () => setIsBathsOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {bathsInput ? `${bathsInput}+ Baths` : 'Any Baths'}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isBathsOpen && bathsPanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: bathsPanelPos.top, left: bathsPanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-56">
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      {['1', '2', '3', '4'].map((n) => (
                        <button key={n} onClick={() => { setBathsInput(n); setIsBathsOpen(false); }} className={`px-3 py-1.5 rounded-lg text-[13px] font-semibold border transition-colors ${bathsInput === n ? 'bg-[#2ec440] text-white border-[#2ec440]' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                          {n}+
                        </button>
                      ))}
                    </div>
                    <div className="w-full h-px bg-slate-100 mb-3" />
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Custom</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Type any number"
                      value={bathsInput}
                      onChange={(e) => setBathsInput(e.target.value.replace(/[^\d]/g, ''))}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]"
                    />
                  </div>
                )}
              </div>

              {/* Type — exhaustive checklist of every type a buyer would actually look
                  for (see TYPE_OPTIONS), not collapsed to the 3 underlying buckets —
                  same two-column pattern as Amenities since there are as many options. */}
              <div className="relative grow">
                <button
                  ref={typeButtonRef}
                  data-filter-trigger
                  onClick={() => (isTypeOpen ? setIsTypeOpen(false) : openPanel(typeButtonRef, 288, setTypePanelPos, () => setIsTypeOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {selectedTypeLabels.length === 0
                    ? 'Any Type'
                    : selectedTypeLabels.length === 1
                    ? (typeChoices.find((t) => t.key === selectedTypeLabels[0])?.label ?? selectedTypeLabels[0])
                    : `Types (${selectedTypeLabels.length})`}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isTypeOpen && typePanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: typePanelPos.top, left: typePanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-72">
                    <h3 className="font-bold text-slate-900 mb-2 text-[15px]">Property Type</h3>
                    <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                      {typeChoices.map(({ key, label }) => {
                        const checked = selectedTypeLabels.includes(key);
                        return (
                          <label key={key} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-[13px] text-slate-700 font-medium">
                            <input type="checkbox" checked={checked} onChange={() => toggleTypeLabel(key)} className="accent-[#2ec440] w-4 h-4 cursor-pointer" />
                            {label}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Country — checklist panel supporting multiple selections at once
                  (see COUNTRY_OPTIONS), rather than a single free-text field that
                  silently matched nothing if you typed a city instead of a country. */}
              <div className="relative grow">
                <button
                  ref={regionButtonRef}
                  data-filter-trigger
                  onClick={() => (isRegionOpen ? setIsRegionOpen(false) : openPanel(regionButtonRef, 256, setRegionPanelPos, () => setIsRegionOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {region || 'Any Region'}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isRegionOpen && regionPanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: regionPanelPos.top, left: regionPanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-64">
                    <h3 className="font-bold text-slate-900 mb-2 text-[15px]">Region</h3>
                    <div className="flex flex-col gap-0.5">
                      {(['', ...CONTINENTS] as (Continent | '')[]).map((name) => {
                        const count = name ? visibleProperties.filter((p) => continentOf(getPropertyCountry(p).code) === name).length : visibleProperties.length;
                        return (
                          <button
                            key={name || 'any'}
                            type="button"
                            onClick={() => chooseRegion(name)}
                            className={`flex items-center justify-between rounded-lg px-3 py-2 text-left text-[14px] font-medium transition-colors ${region === name ? 'bg-slate-50 text-[#2ec440]' : 'text-slate-700 hover:bg-slate-50'}`}
                          >
                            <span>{name || 'Any region'}</span>
                            <span className="text-[12px] font-semibold text-slate-400">{count}</span>
                          </button>
                        );
                      })}
                      {/* The USA is a country, but it is the one with homes from Zillow, so it can be picked from here too. */}
                      <div className="my-1 border-t border-slate-100" />
                      <button
                        type="button"
                        onClick={() => { countryTouched.current = true; setRegion(''); setSelectedCountryCodes(['US']); setIsRegionOpen(false); }}
                        className={`flex items-center justify-between rounded-lg px-3 py-2 text-left text-[14px] font-medium transition-colors ${selectedCountryCodes.length === 1 && selectedCountryCodes[0] === 'US' ? 'bg-slate-50 text-[#2ec440]' : 'text-slate-700 hover:bg-slate-50'}`}
                      >
                        <span>United States</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="relative grow">
                <button
                  ref={countryButtonRef}
                  data-filter-trigger
                  onClick={() => (isCountryOpen ? setIsCountryOpen(false) : openPanel(countryButtonRef, 288, setCountryPanelPos, () => setIsCountryOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {selectedCountryCodes.length === 0
                    ? 'Any Country'
                    : selectedCountryCodes.length === 1
                    ? COUNTRY_OPTIONS.find((c) => c.code === selectedCountryCodes[0])?.name ?? 'Country'
                    : `Countries (${selectedCountryCodes.length})`}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isCountryOpen && countryPanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: countryPanelPos.top, left: countryPanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-72">
                    <h3 className="font-bold text-slate-900 mb-2 text-[15px]">Countries</h3>
                    <input
                      type="text"
                      placeholder="Search countries…"
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      className="w-full mb-2 px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]"
                    />
                    <div className="grid grid-cols-1 gap-1 max-h-56 overflow-y-auto pr-1">
                      {COUNTRY_OPTIONS.filter((c) => (!region || continentOf(c.code) === region) && c.name.toLowerCase().includes(countrySearch.trim().toLowerCase())).sort((a, b) => (a.code === 'US' ? -1 : 0) - (b.code === 'US' ? -1 : 0)).map((c) => {
                        const checked = selectedCountryCodes.includes(c.code);
                        return (
                          <label key={c.code} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-[13px] text-slate-700 font-medium">
                            <input type="checkbox" checked={checked} onChange={() => toggleCountry(c.code)} className="accent-[#2ec440] w-4 h-4 cursor-pointer" />
                            {c.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Top Picks — a plain toggle, not a popover (nothing to choose beyond
                  on/off). Filters to whatever's currently showing the "Top Pick" badge
                  (see PropertyCard.tsx) without ever naming promotion anywhere. Its own
                  standalone pill, the next one after Country — not folded into a
                  property-attribute filter like Type or Amenities. */}
              <button
                type="button"
                onClick={() => setTopPicksOnly((v) => !v)}
                aria-pressed={topPicksOnly}
                className={`grow justify-center rounded-full px-5 py-2.5 font-medium text-[14px] shadow-sm flex items-center gap-2 transition-all border ${
                  topPicksOnly ? 'bg-[#2ec440] border-[#2ec440] text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <svg className="w-4 h-4" fill={topPicksOnly ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.539 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.784.57-1.838-.196-1.539-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.783-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" /></svg>
                Top Picks
              </button>

              <button
                type="button"
                onClick={() => setInstallmentsOnly((v) => !v)}
                aria-pressed={installmentsOnly}
                className={`grow rounded-full px-5 py-2.5 font-medium text-[14px] shadow-sm transition-all border ${
                  installmentsOnly ? 'bg-[#2ec440] border-[#2ec440] text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                Installments
              </button>

              {/* Area Size — a pill button matching Status/Price/Beds/etc, opening a
                  small popover with custom min/max sqm inputs (same fixed-position
                  pattern as Price) rather than exposing two inline number inputs. */}
              <div className="relative grow">
                <button
                  ref={areaButtonRef}
                  data-filter-trigger
                  onClick={() => (isAreaOpen ? setIsAreaOpen(false) : openPanel(areaButtonRef, 264, setAreaPanelPos, () => setIsAreaOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {minSqm || maxSqm ? `${minSqm || '0'} – ${maxSqm || 'Any'} sqm` : 'Area Size'}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isAreaOpen && areaPanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: areaPanelPos.top, left: areaPanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-64">
                    <h3 className="font-bold text-slate-900 mb-3 text-[15px]">Area Size (sqm)</h3>
                    <div className="flex items-center gap-3">
                      <input type="number" placeholder="Min" value={minSqm} onChange={(e) => setMinSqm(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]" />
                      <span className="text-slate-400 font-medium">–</span>
                      <input type="number" placeholder="Max" value={maxSqm} onChange={(e) => setMaxSqm(e.target.value)} className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]" />
                    </div>
                  </div>
                )}
              </div>

              {/* City / District */}
              <div className="relative grow">
                <input
                  type="text"
                  placeholder="City / District"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                  className="w-full min-w-[160px] bg-white border border-slate-200 rounded-full pl-5 pr-8 py-2.5 font-medium text-[14px] text-slate-700 placeholder:text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 shadow-sm transition-all"
                />
                {cityInput && (
                  <button onClick={() => setCityInput('')} aria-label="Clear city" className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                )}
              </div>

              {/* Amenities — a checklist of common amenities (tick as many as you
                  want) plus a free-text field for anything not in the list; both
                  read/write the same comma-separated keywordsInput (see
                  toggleAmenity above), matched against any one, not all. */}
              <div className="relative grow">
                <button
                  ref={amenitiesButtonRef}
                  data-filter-trigger
                  onClick={() => (isAmenitiesOpen ? setIsAmenitiesOpen(false) : openPanel(amenitiesButtonRef, 288, setAmenitiesPanelPos, () => setIsAmenitiesOpen(true)))}
                  className="bg-white border border-slate-200 rounded-full px-5 py-2.5 font-medium text-[14px] text-slate-700 hover:border-slate-300 shadow-sm flex w-full items-center justify-between gap-2 transition-all"
                >
                  {selectedAmenities.length > 0 ? `Amenities (${selectedAmenities.length})` : 'Amenities'}
                  <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                </button>
                {isAmenitiesOpen && amenitiesPanelPos && (
                  <div data-filter-panel style={{ position: 'fixed', top: amenitiesPanelPos.top, left: amenitiesPanelPos.left }} className="bg-white border border-slate-200 rounded-2xl shadow-xl p-4 z-50 w-72">
                    <h3 className="font-bold text-slate-900 mb-2 text-[15px]">Amenities</h3>
                    <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                      {AMENITY_OPTIONS.map((label) => {
                        const checked = selectedAmenities.some((k) => k.toLowerCase() === label.toLowerCase());
                        return (
                          <label key={label} className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-[13px] text-slate-700 font-medium">
                            <input type="checkbox" checked={checked} onChange={() => toggleAmenity(label)} className="accent-[#2ec440] w-4 h-4 cursor-pointer" />
                            {label}
                          </label>
                        );
                      })}
                    </div>
                    <div className="w-full h-px bg-slate-100 my-3" />
                    <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Or type your own</label>
                    <input
                      type="text"
                      placeholder="e.g. rooftop, sea view"
                      value={keywordsInput}
                      onChange={(e) => setKeywordsInput(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-all text-[14px]"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">Comma-separated — matches any one.</p>
                  </div>
                )}
              </div>
                  </div>
                  {sheet && (
                    <div className="flex gap-3 border-t border-slate-100 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                      <button type="button" onClick={() => { clearAll(); }} className="min-h-12 rounded-xl border border-slate-200 px-5 text-sm font-bold text-slate-700">Clear all</button>
                      <button type="button" onClick={() => { closeAllPanels(); setSheetOpen(false); }} className="min-h-12 flex-1 rounded-xl bg-[#2ec440] px-5 text-sm font-bold text-white">
                        Show {filteredProperties.length} {filteredProperties.length === 1 ? 'result' : 'results'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
          </div>
        </div>

        {/* ── Title row ──────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {heading}
            </h1>
            <p className="text-slate-500 text-sm font-medium">
              {listingsLoaded && usHomes !== 'loading' ? `${filteredProperties.length + usCount} ${filteredProperties.length + usCount === 1 ? 'result' : 'results'}` : listingsFailed ? '' : 'Loading…'}
              {aiFilters && <span className="ml-2 inline-flex items-center gap-1 text-[#2ec440] font-semibold"><svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5L12 2z" /></svg>AI filtered · <button onClick={clearAll} className="underline underline-offset-2 hover:text-[#28b039]">clear</button></span>}
            </p>
            <span ref={setCitySlot} className="flex items-center" />
          </div>
          <div className="flex items-center gap-1">
            {/* Saved searches — only appears once there's at least one, so it never crowds a
             *  first-time visitor's view. Subtle on purpose, same treatment as Save search
             *  below: plain text/icon, no border or shadow, until hovered. */}
            {savedSearches.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setIsSavedOpen((v) => !v); setIsSortOpen(false); }}
                  className="hidden sm:flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-3 py-1.5 rounded-lg transition-colors select-none"
                >
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path d="M5 3a2 2 0 00-2 2v12l7-4 7 4V5a2 2 0 00-2-2H5z" /></svg>
                  Saved ({savedSearches.length})
                </button>
                {isSavedOpen && (
                  <div className="absolute top-full right-0 mt-2 bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-50 w-72 max-h-80 overflow-y-auto">
                    {savedSearches.map((s) => (
                      <div key={s.id} className="flex items-center gap-1 px-2 hover:bg-slate-50">
                        <button onClick={() => applySavedSearch(s.criteria)} className="flex-1 text-left px-2 py-2.5 text-[14px] font-medium text-slate-700 truncate">
                          {s.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleSearchAlerts(s.id, s.alerts !== true)}
                          aria-label={s.alerts ? `Turn off alerts for: ${s.label}` : `Get alerts for: ${s.label}`}
                          aria-pressed={s.alerts === true}
                          className={`shrink-0 p-1.5 transition-colors ${s.alerts ? 'text-[#2ec440]' : 'text-slate-300 hover:text-slate-600'}`}
                        >
                          <svg className="w-4 h-4" fill={s.alerts ? 'currentColor' : 'none'} stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m6 0a3 3 0 11-6 0" /></svg>
                        </button>
                        <button
                          onClick={() => savedSearchActions.remove(s.id)}
                          aria-label={`Remove saved search: ${s.label}`}
                          className="shrink-0 p-1.5 text-slate-300 hover:text-red-500 transition-colors"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Save search — deliberately subtle (plain text/icon, no border or background
             *  until hovered) so it doesn't compete with the filter pills above or the Sort
             *  control next to it; this is a quiet secondary action, not a primary one. */}
            <button
              type="button"
              onClick={saveCurrentSearch}
              className="hidden sm:flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-50 px-3 py-1.5 rounded-lg transition-colors select-none"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 3a2 2 0 00-2 2v12l7-4 7 4V5a2 2 0 00-2-2H5z" /></svg>
              Save search
            </button>

            <div className="relative">
              <div onClick={() => { setIsSortOpen(!isSortOpen); setIsSavedOpen(false); }} className="hidden sm:flex items-center gap-1 text-sm font-bold text-slate-900 cursor-pointer hover:bg-slate-50 px-3 py-1.5 rounded-lg transition-colors border border-slate-200 select-none">
                Sort: <span className="text-slate-500">{SORT_LABELS[sortBy]}</span>
                <svg className="w-4 h-4 ml-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
              </div>
              {isSortOpen && (
                <div className="absolute top-full right-0 mt-2 bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-50 w-48">
                  {(Object.keys(SORT_LABELS) as SortOption[]).map((opt) => (
                    <button
                      key={opt}
                      onClick={() => { setSortBy(opt); setIsSortOpen(false); }}
                      className="w-full text-left px-4 py-2 hover:bg-slate-50 text-[14px] font-medium text-slate-700 transition-colors"
                    >
                      {SORT_LABELS[opt]}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <LanguagePicker className="ml-2" />
          </div>
        </div>
      </div>

      {/* ── Property grid ─────────────────────────────────────────────────── */}
      <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 md:px-8 flex-1 pb-12">
        {!listingsLoaded ? (
          listingsFailed ? (
            <div className="text-center py-24 bg-white rounded-3xl border border-slate-200 mt-4 max-w-2xl mx-auto shadow-sm">
              <h3 className="text-xl font-bold text-slate-900 mb-2">We could not load the listings</h3>
              <button type="button" onClick={notifyPropertiesChanged} className="mt-2 bg-[#2ec440] hover:bg-[#28b039] text-white font-bold py-2.5 px-6 rounded-full transition-colors shadow-sm">
                Try again
              </button>
            </div>
          ) : (
            <PropertyGridSkeleton className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" />
          )
        ) : filteredProperties.length > 0 ? (
          <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProperties.map((property) => (
              <PropertyCard key={property.id} property={property} />
            ))}
          </div>
        ) : usHomes !== 'off' ? null : (
          <div className="text-center py-32 bg-white rounded-3xl border border-slate-200 mt-4 max-w-2xl mx-auto shadow-sm">
            <svg className="w-16 h-16 text-slate-300 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
            <h3 className="text-xl font-bold text-slate-900 mb-2">No exact matches</h3>
            <p className="text-slate-500 mb-6">
              {aiFilters ? "No listings match your dream home yet." : "Try changing or removing some of your filters."}
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <button onClick={clearAll} className="bg-[#2ec440] hover:bg-[#28b039] text-white font-bold py-2.5 px-6 rounded-full transition-colors shadow-sm">
                Clear all filters
              </button>
              <Link href="/build" className="flex items-center gap-2 border border-slate-900 text-slate-900 font-bold py-2.5 px-6 rounded-full hover:bg-slate-900 hover:text-white transition-colors">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
                Design &amp; Build My Home
              </Link>
            </div>
          </div>
        )}

        {/* US homes from Zillow: for a visitor looking at the USA (picked in the Country filter, or where they are when none is picked). Shows nothing until the server switches it on. */}
        {(selectedCountryCodes.includes('US') || region === 'North America' || (selectedCountryCodes.length === 0 && currentCountry?.code === 'US')) && <ZillowListings onCount={onUsHomes} citySlot={citySlot} matches={matchesFilters} compare={compareProperties} cityHint={cityInput.trim() || searchTerm.trim()} />}
      </div>

      {/* ── Floating "Describe Your Desired Property" button ─────────────── */}
      <button
        onClick={openDreamPanel}
        className={`fixed bottom-8 right-6 z-40 flex items-center gap-2 font-bold text-[14px] px-5 py-3 rounded-full shadow-xl transition-all duration-200 hover:scale-105 active:scale-95 ${
          aiFilters ? 'bg-[#2ec440] hover:bg-[#28b039] text-white' : 'bg-slate-900 hover:bg-[#2ec440] text-white'
        }`}
      >
        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2l1.5 4.5L18 8l-4.5 1.5L12 14l-1.5-4.5L6 8l4.5-1.5L12 2zM5 15l.9 2.7L8.6 19l-2.7.9L5 22.6l-.9-2.7L1.4 19l2.7-.9L5 15zM19 15l.9 2.7 2.7.9-2.7.9L19 22.6l-.9-2.7-2.7-.9 2.7-.9L19 15z" />
        </svg>
        {aiFilters ? 'AI Active — Edit' : 'Describe Your Desired Property'}
        {aiFilters && <span className="w-2.5 h-2.5 rounded-full bg-white border-2 border-[#2ec440] absolute -top-0.5 -right-0.5" />}
      </button>

      {/* ── Slide-in AI search panel ──────────────────────────────────────── */}
      {isDreamOpen && (
        <>
          <div
            className={`fixed inset-0 z-40 bg-black/30 transition-opacity duration-300 ${dreamVisible ? 'opacity-100' : 'opacity-0'}`}
            onClick={closeDreamPanel}
          />
          <div className={`fixed top-0 right-0 bottom-0 z-50 w-full sm:w-[420px] bg-white shadow-2xl transition-transform duration-300 ease-in-out ${dreamVisible ? 'translate-x-0' : 'translate-x-full'}`}>
            <AISearchCard
              visibleProperties={visibleProperties}
              onFiltersChange={(f) => setAiFilters(f)}
              hasActiveFilter={!!aiFilters}
              matchCount={filteredProperties.length}
              onClearFilter={clearAll}
              onClose={closeDreamPanel}
            />
          </div>
        </>
      )}
    </div>
  );
}

export default function PropertiesPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 md:px-8 pt-8 pb-12">
          <PropertyGridSkeleton className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" />
        </div>
      }
    >
      <PropertiesContent />
    </Suspense>
  );
}
