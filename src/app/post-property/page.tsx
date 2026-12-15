"use client";

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import RequireAuth from '@/components/shared/RequireAuth';
import ApplyGate from '@/components/manager/ApplyGate';
import PostingPaywall from '@/components/postingPlans/PostingPaywall';
import { useAuth } from '@/lib/auth-context';
import { useIsAdministrator } from '@/lib/admin/hooks';
import { hasOrgPermission } from '@/lib/orgPermissions';
import FormattedNumberInput from '@/components/shared/FormattedNumberInput';
import PhoneInput, { cleanPhone, phoneProblem } from '@/components/shared/PhoneInput';
import CategorizedPhotoUpload from '@/components/CategorizedPhotoUpload';
import PhotoLimitNotice from '@/components/PhotoLimitNotice';
import { deriveImageFields, type CategorizedPhoto, type PhotoCategory } from '@/lib/photoCategories';
import { MAX_VIDEO_BYTES, uploadMedia, videoContentType } from '@/lib/media/upload';
import { AMENITY_OPTIONS, COMMERCIAL_FEATURE_OPTIONS, LAND_FEATURE_OPTIONS, PROPERTY_TYPE_OPTIONS, type Property } from '@/lib/properties/types';
import { FloorsParkingFields, PriceBasisToggle } from '@/components/shared/CommercialFields';
import PaymentOptionsFields, { DEFAULT_PAYMENT_OPTIONS, paymentOptionsBody, paymentOptionsProblem, toPaymentOptionsState, type PaymentOptionsState } from '@/components/shared/PaymentOptionsFields';
import { PropertyApi } from '@/lib/properties/api';
import { COUNTRY_OPTIONS, DEFAULT_COUNTRY } from '@/lib/countries';
import { regionsForCountry } from '@/lib/regions';
import DistrictSelect from '@/components/shared/DistrictSelect';
import { useCurrencyOptions } from '@/lib/currencies';
import { notifyPropertiesChanged } from '@/lib/sellerListings/hooks';
import { useToast } from '@/lib/toast-context';
import { useLanguage } from '@/lib/i18n/language';
import Select from "@/components/shared/Select";
import { formatPlace } from "@/lib/properties/place";
import { IosOwnerGate } from "@/components/OwnerToolsNotice";

const PROPERTY_API_URL = process.env.NEXT_PUBLIC_PROPERTY_API_URL || 'http://localhost:8081/api/property-service';

function PostPropertyForm() {
  const { t } = useLanguage();
  const router = useRouter();
  const { token, isApprovedSeller, account } = useAuth();
  const isAdmin = useIsAdministrator();
  // Organisation admins with the Properties permission post like platform admins do: for owners who have no account here.
  const isOrgStaff = (account?.roles.includes('organization_admin') ?? false) && hasOrgPermission(account?.permissions, 'manage_properties');
  const isStaff = isAdmin || isOrgStaff;
  const homePath = isAdmin ? '/admin/properties' : isOrgStaff ? '/org-admin/properties' : '/manager';
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const ownerFilled = !!(ownerName.trim() || ownerEmail.trim() || ownerPhone.trim());
  const { showToast } = useToast();
  // ?edit=<id> resumes an existing draft — see ListingActionsMenu.tsx's "Submit for Review"
  // action, which is the only place this link is generated.
  const editId = useSearchParams().get('edit');
  const [loadingDraft, setLoadingDraft] = useState(!!editId);
  const [draftLoadError, setDraftLoadError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState('');
  const [showPaywall, setShowPaywall] = useState(false);

  const [title, setTitle] = useState('');
  const [listingType, setListingType] = useState<'' | Property['type']>('');
  // Tracks the specific label the seller picked (e.g. "Villa"), not just its
  // underlying bucket — several labels share one bucket (see
  // PROPERTY_TYPE_OPTIONS), so a plain <select> keyed on the bucket would
  // lose which exact label was chosen on every re-render.
  const [propertyTypeLabel, setPropertyTypeLabel] = useState('');
  // Options always include 5 major currencies plus the seller's own local
  // one (geo-detected) — see lib/currencies.ts. The selected value defaults
  // to that local currency once detection resolves, but only if the seller
  // hasn't already changed it themselves.
  const { options: currencyOptions, defaultCurrency } = useCurrencyOptions();
  const [currency, setCurrency] = useState('USD');
  const [currencyTouched, setCurrencyTouched] = useState(false);
  if (!currencyTouched && defaultCurrency !== currency) setCurrency(defaultCurrency);
  const [price, setPrice] = useState('');
  const [location, setLocation] = useState('');
  const [country, setCountry] = useState(DEFAULT_COUNTRY.name);
  const [district, setDistrict] = useState('');
  const propertyTypeBucket = PROPERTY_TYPE_OPTIONS.find((o) => o.label === propertyTypeLabel)?.bucket;
  const isCommercialType = propertyTypeBucket === 'commercial';
  // Homes for sale say how a buyer may pay: in full and/or in installments.
  const offersPayment = listingType === 'sale' && (propertyTypeBucket === 'house' || propertyTypeBucket === 'apartment');
  const [paymentOptions, setPaymentOptions] = useState<PaymentOptionsState>(DEFAULT_PAYMENT_OPTIONS);
  const [priceBasis, setPriceBasis] = useState<'total' | 'per_sqm'>('total');
  const [floors, setFloors] = useState('');
  const [parking, setParking] = useState('');
  const [bedrooms, setBedrooms] = useState('');
  const [bathrooms, setBathrooms] = useState('');
  // Always the source of truth in sqm — matches Property.sqm and the
  // /properties Area Size filter, which is sqm-only. sqKm is purely a
  // display/entry convenience (useful for large land plots) layered on top;
  // see sqmDisplayValue/handleSqmChange below.
  const [sqm, setSqm] = useState('');
  const [sqmUnit, setSqmUnit] = useState<'sqm' | 'sqkm'>('sqm');
  const [description, setDescription] = useState('');
  const [amenities, setAmenities] = useState<string[]>([]);
  const [photos, setPhotos] = useState<CategorizedPhoto[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const videoFailed = useRef(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);

  // Resuming a draft — pre-fill everything it already has. A draft can be missing almost any
  // field (see lib/properties/types.ts's Property comment), so every setter below falls back to
  // this form's own empty default rather than assuming the value is present.
  useEffect(() => {
    if (!editId || !token) return;
    let cancelled = false;
    PropertyApi.byId(editId, token).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setDraftLoadError(result.error);
        setLoadingDraft(false);
        return;
      }
      const p = result.data;
      if (p.status !== 'draft') {
        setDraftLoadError('This listing has already been submitted.');
        setLoadingDraft(false);
        return;
      }
      setTitle(p.title || '');
      setListingType(p.type || '');
      const matchedLabel = PROPERTY_TYPE_OPTIONS.find((o) => o.bucket === p.propertyType)?.label;
      setPropertyTypeLabel((PROPERTY_TYPE_OPTIONS.some((o) => o.label === p.propertyLabel) ? p.propertyLabel : undefined) || matchedLabel || '');
      if (p.currency) {
        setCurrency(p.currency.replace(/\/month$/, ''));
        setCurrencyTouched(true);
      }
      setPrice(p.price ? String(p.price) : '');
      setLocation(formatPlace(p.location, p.city));
      setCountry(p.country || DEFAULT_COUNTRY.name);
      setDistrict(p.district || '');
      setPriceBasis(p.priceBasis === 'per_sqm' ? 'per_sqm' : 'total');
      setPaymentOptions(toPaymentOptionsState(p.paymentOptions));
      setFloors(p.floors ? String(p.floors) : '');
      setParking(p.parkingSpaces ? String(p.parkingSpaces) : '');
      setBedrooms(p.bedrooms ? String(p.bedrooms) : '');
      setBathrooms(p.bathrooms ? String(p.bathrooms) : '');
      setSqm(p.sqm ? String(p.sqm) : '');
      setDescription(p.description || '');
      setAmenities(p.amenities || []);
      if (p.listedOnBehalf) {
        setOwnerName(p.ownerName || '');
        setOwnerEmail(p.ownerEmail || '');
        setOwnerPhone(p.ownerPhone || '');
      }
      setPhotos((p.photos || []).map((ph) => ({ url: ph.url, category: (ph.category as PhotoCategory) || 'interior_other' })));
      setLoadingDraft(false);
    });
    return () => {
      cancelled = true;
    };
  }, [editId, token]);

  if (!isApprovedSeller && !isStaff) {
    return <ApplyGate />;
  }

  if (loadingDraft) {
    return <div className="min-h-[60vh] flex items-center justify-center text-sm font-semibold text-slate-400">{t('Loading your draft…')}</div>;
  }

  if (draftLoadError) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-slate-600">{t(draftLoadError)}</p>
        <Link href={homePath} className="font-bold text-[#2ec440] hover:text-[#28b039] transition-colors">{isStaff ? t('Back to Properties') : t('Back to Owner Portal')}</Link>
      </div>
    );
  }

  // No pre-emptive quota check here any more — property-service is the authoritative check
  // (it calls payment-service's quota/consume immediately before creating the listing) and
  // returns 403 if the account is over its monthly cap, which handleSubmit below catches and
  // switches to the paywall instead of trying to predict the answer client-side.
  if (showPaywall) {
    return <PostingPaywall onClose={() => setShowPaywall(false)} />;
  }

  // Furnishing status matters most for apartment-style listings (Apartment/
  // Condo/Studio share the "apartment" bucket) — surfaced as its own toggle
  // there instead of leaving it to be found inside the generic Amenities
  // checklist below. Both read/write the exact same "Furnished" amenity tag,
  // so it stays filterable on /properties either way — no new field.
  const isApartmentType = PROPERTY_TYPE_OPTIONS.find((o) => o.label === propertyTypeLabel)?.bucket === 'apartment';
  const isFurnished = amenities.some((a) => a.toLowerCase() === 'furnished');

  const toggleAmenity = (label: string) => {
    setAmenities((prev) => (prev.includes(label) ? prev.filter((a) => a !== label) : [...prev, label]));
  };

  // 1 sq km = 1,000,000 sqm. sqm itself never changes when the unit toggle
  // changes — only how it's displayed/typed — so switching units just
  // reformats the same number instead of losing or corrupting it.
  const sqmDisplayValue = sqm === '' ? '' : sqmUnit === 'sqkm' ? String(Number(sqm) / 1_000_000) : sqm;
  function handleSqmChange(raw: string) {
    if (raw === '') { setSqm(''); return; }
    const n = Number(raw);
    if (Number.isNaN(n)) return;
    setSqm(String(sqmUnit === 'sqkm' ? n * 1_000_000 : n));
  }

  // Shared by both the full submit and the draft save — the only differences between the two
  // calls are which endpoint they hit and the `draft` flag (see handleSubmit/handleSaveDraft).
  // A video that cannot be uploaded does not stop the listing: it is saved without it and the person is told to add it by editing.
  const tellIfVideoFailed = () => { if (videoFailed.current) showToast(t('Your property was saved, but the video could not be uploaded. Edit the listing to add it.'), 'error'); };

  async function buildFields(draft = false) {
    const propertyType = PROPERTY_TYPE_OPTIONS.find((o) => o.label === propertyTypeLabel)?.bucket;
    // The single "City / Location" input (e.g. "Nyarutarama, Kigali") carries both the
    // neighborhood and the city — split it here rather than asking for two form fields.
    const [neighborhood, ...cityParts] = location.split(',');
    const city = cityParts.length ? cityParts.join(',').trim() : neighborhood.trim();
    // No stand-in picture: a listing without photos is not published (checked on submit), a draft may have none yet.
    const { imageUrl, galleryImages } = photos.length ? deriveImageFields(photos, '') : { imageUrl: '', galleryImages: [] as string[] };
    let videoUrl: string | undefined;
    if (videoFile) {
      const videoType = videoContentType(videoFile);
      if (!videoType) throw new Error('Video must be MP4, WebM, or MOV.');
      if (videoFile.size > MAX_VIDEO_BYTES) throw new Error('That video is too large. Choose one under 150 MB, or record it in a lower quality.');
      videoFailed.current = false;
      try {
        videoUrl = await uploadMedia(videoFile, videoType, token);
      } catch {
        videoFailed.current = true;
      }
    } else {
      videoFailed.current = false;
    }
    return {
      title,
      description: description.trim(),
      price: Number(price) || 0,
      currency: listingType === 'rent' ? `${currency}/month` : currency,
      location: neighborhood.trim(),
      city,
      // Left blank stays blank (not 0), so the server can tell "not filled in" from a real 0 (a studio).
      bedrooms: bedrooms === '' ? undefined : Number(bedrooms),
      bathrooms: bathrooms === '' ? undefined : Number(bathrooms),
      sqm: sqm === '' ? undefined : Number(sqm),
      imageUrl,
      galleryImages,
      photos,
      type: listingType || undefined,
      propertyType,
      propertyLabel: propertyType ? propertyTypeLabel : undefined,
      videoUrl,
      country,
      district: district || undefined,
      // Land keeps only the land features; anything ticked for a house before switching the type is dropped.
      amenities: propertyTypeBucket === 'land' ? amenities.filter((a) => LAND_FEATURE_OPTIONS.includes(a)) : isCommercialType ? amenities.filter((a) => COMMERCIAL_FEATURE_OPTIONS.includes(a)) : amenities,
      ...(offersPayment ? { paymentOptions: paymentOptionsBody(paymentOptions) } : {}),
      ...(isCommercialType ? { priceBasis, floors: floors === '' ? undefined : Number(floors), parkingSpaces: parking === '' ? undefined : Number(parking) } : {}),
      // The owner's own contact, for staff posting for an owner with no account. Optional: left empty, the listing shows the
      // poster's own details. A draft keeps it only once it is usable.
      ...(isStaff && (draft ? ownerName.trim() && (ownerEmail.trim() || ownerPhone.trim()) : ownerFilled)
        ? { contact: { name: ownerName.trim(), email: ownerEmail.trim() || undefined, phone: ownerPhone.trim() ? cleanPhone(ownerPhone) : undefined } }
        : {}),
    };
  }

  // Submits for review/publishing — either creating a brand-new listing, or, when resuming a
  // draft (?edit=<id>), the first point its data is fully validated (see property-service's
  // submitProperty). This is also where the seller's posting quota actually gets consumed.
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const propertyType = PROPERTY_TYPE_OPTIONS.find((o) => o.label === propertyTypeLabel)?.bucket;
    if (!listingType || !propertyType || submitting || savingDraft || uploadingPhotos) return;

    setError('');
    // What the server also requires before a listing goes live, said here first and next to the form.
    if (photos.length === 0) { setError('Add at least one photo of the property.'); return; }
    if (description.trim().length < 20) { setError('Describe the property in at least 20 characters.'); return; }
    if (!(Number(price) > 0)) { setError('Enter the price.'); return; }
    if (!(Number(sqm) > 0)) { setError('Enter the size of the property.'); return; }
    if (offersPayment) { const problem = paymentOptionsProblem(paymentOptions, t); if (problem) { setError(problem); return; } }
    if (listingType === 'sale' && propertyType !== 'land' && propertyType !== 'commercial' && !(Number(bedrooms) >= 1 && Number(bathrooms) >= 1)) { setError('A property for sale needs at least 1 bedroom and 1 bathroom.'); return; }
    if (propertyType !== 'land' && propertyType !== 'commercial' && (bedrooms === '' || bathrooms === '')) { setError('Enter the number of bedrooms and bathrooms.'); return; }
    if (isStaff && ownerFilled) {
      if (!ownerName.trim()) { setError("Enter the owner's name."); return; }
      if (!ownerEmail.trim() && !ownerPhone.trim()) { setError('Enter an email or a phone number so buyers can reach the owner.'); return; }
      if (ownerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) { setError("Enter a valid email address for the owner."); return; }
      const phoneError = ownerPhone.trim() ? phoneProblem(ownerPhone) : null;
      if (phoneError) { setError(phoneError); return; }
    }
    setSubmitting(true);
    try {
      const fields = await buildFields();
      if (editId) {
        const result = await PropertyApi.submitDraft(token || '', editId, fields);
        if (!result.ok) {
          setError(result.error);
          setSubmitting(false);
          return;
        }
        notifyPropertiesChanged();
        tellIfVideoFailed();
        router.push(`/properties/${result.data.id}`);
        return;
      }
      const res = await fetch(`${PROPERTY_API_URL}/properties`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(fields),
      });
      if (!res.ok) {
        if (res.status === 403 && !isStaff) {
          // property-service's own quota check (via payment-service) rejected this post —
          // switch to the paywall instead of showing it as a generic form error.
          setShowPaywall(true);
          setSubmitting(false);
          return;
        }
        const data = await res.json().catch(() => null);
        setError(data?.message || 'Could not publish your listing. Please try again.');
        setSubmitting(false);
        return;
      }
      const data = await res.json();
      notifyPropertiesChanged();
      tellIfVideoFailed();
      router.push(`/properties/${data.property.id}`);
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : 'Could not reach the server. Please try again.');
      setSubmitting(false);
    }
  };

  // Saves without submitting — only `title` is required (see parsePropertyFields in
  // property-service), no quota consumed, never goes to review. Creates a new draft, or updates
  // the one already being resumed.
  const handleSaveDraft = async () => {
    if (!title.trim()) {
      setError('Give your draft a title before saving.');
      return;
    }
    if (submitting || savingDraft || uploadingPhotos) return;
    setError('');
    setSavingDraft(true);
    try {
      const fields = await buildFields(true);
      if (editId) {
        const res = await fetch(`${PROPERTY_API_URL}/properties/${editId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(fields),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          setError(data?.message || 'Could not save your draft. Please try again.');
          setSavingDraft(false);
          return;
        }
      } else {
        const res = await fetch(`${PROPERTY_API_URL}/properties`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ ...fields, draft: true }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          setError(data?.message || 'Could not save your draft. Please try again.');
          setSavingDraft(false);
          return;
        }
      }
      notifyPropertiesChanged();
      if (videoFailed.current) tellIfVideoFailed();
      else showToast(t('Draft saved.'));
      router.push(homePath);
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : 'Could not reach the server. Please try again.');
      setSavingDraft(false);
    }
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Form */}
      <section className="max-w-3xl mx-auto px-6 sm:px-10 pt-32 pb-20">
        <div className="mb-10">
          <h1 className="text-2xl font-bold text-slate-900 mb-3">{editId ? t('Finish your draft') : t('List your property')}</h1>
          <p className="text-slate-500">
            {editId
              ? t("Fill in what's missing, then submit it for review.")
              : t("Fill in the details below. Most listings are reviewed before going live — save as a draft if you're not ready to submit yet.")}
          </p>
        </div>
        {error && (
          <p className="mb-6 rounded-lg bg-red-50 border border-red-100 text-red-600 text-sm font-semibold px-4 py-3">
            {t(error)}
          </p>
        )}
        <form className="space-y-8" onSubmit={handleSubmit}>
          <div>
            <h2 className="text-xl font-bold text-slate-900 mb-5">{t('Property details')}</h2>
            <div className="grid sm:grid-cols-2 gap-5">
              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Title')}</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('e.g. Luxury Villa with Pool in Nyarutarama')}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Listing Type')}</label>
                <Select
                  value={listingType}
                  onChange={(e) => setListingType(e.target.value as Property['type'])}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
                  required
                >
                  <option value="" disabled>{t('Select type')}</option>
                  <option value="sale">{t('For Sale')}</option>
                  <option value="rent">{t('For Rent')}</option>
                </Select>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Type')}</label>
                <Select
                  value={propertyTypeLabel}
                  onChange={(e) => setPropertyTypeLabel(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
                  required
                >
                  <option value="" disabled>{t('Select type')}</option>
                  {PROPERTY_TYPE_OPTIONS.map(({ label }) => (
                    <option key={label} value={label}>{t(label)}</option>
                  ))}
                </Select>
              </div>

              {isApartmentType && (
                <div className="sm:col-span-2">
                  <label className="block text-sm font-bold text-slate-700 mb-2">{t('Furnishing')}</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => !isFurnished && toggleAmenity('Furnished')}
                      className={`flex-1 py-3 rounded-xl border-2 font-semibold text-sm transition-colors ${
                        isFurnished ? 'border-[#2ec440] bg-[#2ec440]/5 text-[#2ec440]' : 'border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {t('Fully Furnished')}
                    </button>
                    <button
                      type="button"
                      onClick={() => isFurnished && toggleAmenity('Furnished')}
                      className={`flex-1 py-3 rounded-xl border-2 font-semibold text-sm transition-colors ${
                        !isFurnished ? 'border-[#2ec440] bg-[#2ec440]/5 text-[#2ec440]' : 'border-slate-200 text-slate-600 hover:border-slate-300'
                      }`}
                    >
                      {t('Unfurnished')}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Price')}</label>
                <div className="flex gap-2">
                  <FormattedNumberInput
                    value={price}
                    onChange={setPrice}
                    placeholder={t('e.g. 350,000')}
                    className="flex-1 min-w-0 px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                    required
                  />
                  <Select
                    value={currency}
                    onChange={(e) => { setCurrency(e.target.value); setCurrencyTouched(true); }}
                    aria-label={t('Currency')}
                    className="w-24 px-3 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
                  >
                    {currencyOptions.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </Select>
                </div>
              </div>

              {isCommercialType && (
                <div className="sm:col-span-2">
                  <PriceBasisToggle value={priceBasis} onChange={setPriceBasis} />
                </div>
              )}

              {offersPayment && (
                <div className="sm:col-span-2">
                  <label className="block text-sm font-bold text-slate-700 mb-2">{t('Payment options')}</label>
                  <PaymentOptionsFields value={paymentOptions} onChange={setPaymentOptions} />
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Country')}</label>
                <Select
                  value={country}
                  onChange={(e) => { setCountry(e.target.value); setDistrict(''); }}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.name}>{c.name}</option>
                  ))}
                </Select>
              </div>

              {regionsForCountry(country) && (
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">{t('District')}</label>
                  <DistrictSelect country={country} value={district} onChange={setDistrict} />
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('City / Location')}</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={t('e.g. Nyarutarama, Kigali')}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                  required
                />
              </div>

              {isStaff && (
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Owner name')}</label>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      maxLength={120}
                      autoComplete="off"
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Owner email')}</label>
                    <input
                      type="email"
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      autoComplete="off"
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Owner phone')}</label>
                    <PhoneInput value={ownerPhone} onChange={setOwnerPhone} />
                  </div>
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Photos')}</label>
                <CategorizedPhotoUpload photos={photos} onChange={setPhotos} onUploadingChange={setUploadingPhotos} disabled={submitting} />
                <PhotoLimitNotice photoCount={photos.length} />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Video (Optional)')}</label>
                <div className="flex items-center gap-4 p-4 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors">
                  <div className="flex-shrink-0 w-12 h-12 bg-[#2ec440]/10 text-[#2ec440] rounded-lg flex items-center justify-center">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>
                  </div>
                  <div className="flex-grow min-w-0">
                    <input 
                      type="file" 
                      accept="video/*,.mp4,.m4v,.mov,.webm"
                      onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
                      className="block w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-[#2ec440]/10 file:text-[#2ec440] hover:file:bg-[#2ec440]/20 transition-colors" 
                    />
                    {videoFile && <p className="text-xs text-slate-500 mt-2 truncate">{t('Selected')}: {videoFile.name}</p>}
                  </div>
                </div>
              </div>

              {propertyTypeBucket !== 'land' && !isCommercialType && (
                <>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Bedrooms')}</label>
                    <FormattedNumberInput
                      value={bedrooms}
                      onChange={setBedrooms}
                      maxDecimals={0}
                      placeholder={t('e.g. 4')}
                      required
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Bathrooms')}</label>
                    <FormattedNumberInput
                      value={bathrooms}
                      onChange={setBathrooms}
                      maxDecimals={0}
                      placeholder={t('e.g. 3')}
                      required
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                    />
                  </div>
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Size')}</label>
                <div className="flex gap-2">
                  <FormattedNumberInput
                    value={sqmDisplayValue}
                    onChange={handleSqmChange}
                    maxDecimals={sqmUnit === 'sqkm' ? 6 : 2}
                    required
                    placeholder={sqmUnit === 'sqkm' ? t('e.g. 0.5') : t('e.g. 450')}
                    className="flex-1 min-w-0 px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                  />
                  <Select
                    value={sqmUnit}
                    onChange={(e) => setSqmUnit(e.target.value as 'sqm' | 'sqkm')}
                    aria-label={t('Size unit')}
                    className="w-28 px-3 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
                  >
                    <option value="sqm">sqm</option>
                    <option value="sqkm">sq km</option>
                  </Select>
                </div>
              </div>

              {isCommercialType && (
                <div className="sm:col-span-2">
                  <FloorsParkingFields floors={floors} parking={parking} onFloors={setFloors} onParking={setParking} />
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-700 mb-2">{t('Description')}</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={5}
                  placeholder={t('Tell buyers or renters what makes this property special...')}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors resize-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-bold text-slate-700 mb-2">{propertyTypeBucket === 'land' ? t('Land features') : isCommercialType ? t('Features') : t('Amenities')}</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-4 border border-slate-200 rounded-xl">
                  {(propertyTypeBucket === 'land' ? LAND_FEATURE_OPTIONS : isCommercialType ? COMMERCIAL_FEATURE_OPTIONS : AMENITY_OPTIONS.filter((label) => !(isApartmentType && label === 'Furnished'))).map((label) => (
                    <label key={label} className="flex items-center gap-2 text-sm text-slate-700 font-medium cursor-pointer">
                      <input type="checkbox" checked={amenities.includes(label)} onChange={() => toggleAmenity(label)} className="accent-[#2ec440] w-4 h-4 cursor-pointer" />
                      {t(label)}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={submitting || savingDraft || uploadingPhotos}
              className="w-full sm:w-auto sm:px-8 border-2 border-slate-200 text-slate-700 font-bold py-4 rounded-xl transition-colors hover:border-slate-300 disabled:opacity-60"
            >
              {savingDraft ? t('Saving…') : t('Save as Draft')}
            </button>
            <button type="submit" disabled={submitting || savingDraft || uploadingPhotos} className="w-full flex-1 bg-slate-900 hover:bg-[#2ec440] text-white font-bold py-4 rounded-xl transition-colors shadow-lg disabled:opacity-60">
              {submitting ? t('Submitting…') : uploadingPhotos ? t('Uploading photos…') : editId ? t('Submit for Review') : t('Publish Listing')}
            </button>
          </div>

          <p className="text-center text-slate-500 text-sm">
            {t('Submitted listings are reviewed before going live, unless auto-publish applies to your area. Track its status from your')}{' '}
            <Link href="/manager" className="font-bold text-[#2ec440] hover:text-[#28b039] transition-colors">{t('Owner Portal')}</Link>.
          </p>
        </form>
      </section>
    </div>
  );
}

function PostPropertyContent() {
  return (
    <RequireAuth>
      <Suspense fallback={null}>
        <PostPropertyForm />
      </Suspense>
    </RequireAuth>
  );
}

export default function PostPropertyPage() {
  return (
    <IosOwnerGate>
      <PostPropertyContent />
    </IosOwnerGate>
  );
}
