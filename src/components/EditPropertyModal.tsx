"use client";

import { useState } from 'react';
import Dialog from './Dialog';
import CategorizedPhotoUpload from './CategorizedPhotoUpload';
import PhotoLimitNotice from './PhotoLimitNotice';
import { useAuth } from '@/lib/auth-context';
import { MAX_VIDEO_BYTES, uploadMedia, videoContentType } from '@/lib/media/upload';
import FormattedNumberInput from '@/components/shared/FormattedNumberInput';
import PhoneInput, { cleanPhone, phoneProblem } from '@/components/shared/PhoneInput';
import { notifyPropertiesChanged } from '@/lib/sellerListings/hooks';
import { deriveImageFields, isPhotoCategory, type CategorizedPhoto } from '@/lib/photoCategories';
import { AMENITY_OPTIONS, COMMERCIAL_FEATURE_OPTIONS, LAND_FEATURE_OPTIONS, PROPERTY_TYPE_OPTIONS, type Property } from '@/lib/properties/types';
import { FloorsParkingFields, PriceBasisToggle } from '@/components/shared/CommercialFields';
import PaymentOptionsFields, { paymentOptionsBody, paymentOptionsProblem, toPaymentOptionsState, type PaymentOptionsState } from '@/components/shared/PaymentOptionsFields';
import { COUNTRY_OPTIONS, getPropertyCountry } from '@/lib/countries';
import { useCurrencyOptions } from '@/lib/currencies';
import Select from "@/components/shared/Select";
import { useLanguage } from "@/lib/i18n/language";
import { useToast } from "@/lib/toast-context";

const PROPERTY_API_URL = process.env.NEXT_PUBLIC_PROPERTY_API_URL || 'http://localhost:8081/api/property-service';

interface EditPropertyModalProps {
  property: Property | null;
  onClose: () => void;
}

/** Edits a listing by PATCHing property-service; the owner-or-administrator check happens server-side. */
export default function EditPropertyModal({ property, onClose }: EditPropertyModalProps) {
  const { t } = useLanguage();
  const { token } = useAuth();
  const { showToast } = useToast();
  const [form, setForm] = useState(() => toFormState(property));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // The video: a new file to upload (replacing any current one), or the current one marked for removal.
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoRemoved, setVideoRemoved] = useState(false);
  const [videoInputKey, setVideoInputKey] = useState(0);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  // Display/entry convenience only — form.sqm stays the sqm source of truth
  // (matches Property.sqm and the /properties Area Size filter, sqm-only),
  // same pattern as post-property/page.tsx.
  const [sqmUnit, setSqmUnit] = useState<'sqm' | 'sqkm'>('sqm');
  // Hooks can't be called after the `if (!property) return null;` below, so
  // this runs unconditionally here even though it's only used once that
  // guard passes.
  const { options: baseCurrencyOptions } = useCurrencyOptions();

  // Reset local form state whenever a different property is opened.
  const [openedFor, setOpenedFor] = useState(property?.id);
  if (property && property.id !== openedFor) {
    setOpenedFor(property.id);
    setForm(toFormState(property));
    setError('');
    setSqmUnit('sqm');
    setVideoFile(null);
    setVideoRemoved(false);
    setVideoInputKey((n) => n + 1);
  }

  if (!property) return null;

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    if (uploadingPhotos) { setError('Wait for the photos to finish uploading, then save.'); return; }
    if (form.photos.length === 0) { setError('Add at least one photo of the property.'); return; }
    if (videoFile) {
      if (!videoContentType(videoFile)) { setError('Video must be MP4, WebM, or MOV.'); return; }
      if (videoFile.size > MAX_VIDEO_BYTES) { setError('That video is too large. Choose one under 150 MB, or record it in a lower quality.'); return; }
    }
    if (!(Number(form.sqm) > 0)) { setError('Enter the size of the property.'); return; }
    if (offersPayment) { const problem = paymentOptionsProblem(form.paymentOptions, t); if (problem) { setError(problem); return; } }
    if (form.type === 'sale' && !isLandType && !isCommercialType && !(Number(form.bedrooms) >= 1 && Number(form.bathrooms) >= 1)) { setError('A property for sale needs at least 1 bedroom and 1 bathroom.'); return; }
    // The owner's contact on a listing staff posted for an owner with no account.
    if (property.listedOnBehalf) {
      if (!form.ownerName.trim()) { setError("Enter the owner's name."); return; }
      if (!form.ownerEmail.trim() && !form.ownerPhone.trim()) { setError('Enter an email or a phone number so buyers can reach the owner.'); return; }
      if (form.ownerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.ownerEmail.trim())) { setError('Enter a valid email address for the owner.'); return; }
      const phoneError = form.ownerPhone.trim() ? phoneProblem(form.ownerPhone) : null;
      if (phoneError) { setError(phoneError); return; }
    }
    setSaving(true);
    // A new video goes up first; if that fails the other changes are still saved and the current video stays. Removing the current one is sent as an empty videoUrl.
    let videoUrl: string | undefined;
    let videoFailed = false;
    if (videoFile) {
      setUploadingVideo(true);
      try {
        videoUrl = await uploadMedia(videoFile, videoContentType(videoFile) as string, token);
      } catch {
        videoFailed = true;
      }
      setUploadingVideo(false);
    } else if (videoRemoved && property.videoUrl) {
      videoUrl = '';
    }
    const { imageUrl, galleryImages } = deriveImageFields(form.photos, property.imageUrl);
    const propertyType = PROPERTY_TYPE_OPTIONS.find((o) => o.label === form.propertyTypeLabel)?.bucket ?? 'house';
    const patch = {
      title: form.title,
      description: form.description,
      price: Number(form.price) || property.price,
      currency: form.type === 'rent' ? `${form.currency}/month` : form.currency,
      location: form.location,
      city: form.city,
      country: form.country,
      bedrooms: Number(form.bedrooms) || 0,
      bathrooms: Number(form.bathrooms) || 0,
      sqm: Number(form.sqm) || 0,
      imageUrl,
      galleryImages,
      photos: form.photos,
      ...(videoUrl !== undefined ? { videoUrl } : {}),
      amenities: isLandType ? form.amenities.filter((a) => LAND_FEATURE_OPTIONS.includes(a)) : isCommercialType ? form.amenities.filter((a) => COMMERCIAL_FEATURE_OPTIONS.includes(a)) : form.amenities,
      ...(offersPayment ? { paymentOptions: paymentOptionsBody(form.paymentOptions) } : {}),
      ...(isCommercialType ? { priceBasis: form.priceBasis, floors: form.floors === '' ? 0 : Number(form.floors), parkingSpaces: form.parkingSpaces === '' ? 0 : Number(form.parkingSpaces) } : {}),
      type: form.type,
      propertyType,
      propertyLabel: form.propertyTypeLabel,
      ...(property.listedOnBehalf
        ? { contact: { name: form.ownerName.trim(), email: form.ownerEmail.trim() || undefined, phone: form.ownerPhone.trim() ? cleanPhone(form.ownerPhone) : undefined } }
        : {}),
    };

    if (!token) {
      setError('Please sign in again.');
      setSaving(false);
      return;
    }
    try {
      const res = await fetch(`${PROPERTY_API_URL}/properties/${property.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.message || t('Could not save your changes. Please try again.'));
        setSaving(false);
        return;
      }
    } catch {
      setError('Could not reach the server. Please try again.');
      setSaving(false);
      return;
    }

    notifyPropertiesChanged();
    setSaving(false);
    if (videoFailed) showToast(t('Your property was saved, but the video could not be uploaded. Edit the listing to add it.'), 'error');
    onClose();
  };

  const toggleAmenity = (label: string) => {
    setForm((f) => ({ ...f, amenities: f.amenities.includes(label) ? f.amenities.filter((a) => a !== label) : [...f.amenities, label] }));
  };

  // Same "Furnished" tag as the generic Amenities checklist, just surfaced as
  // its own toggle for apartment-style listings — see post-property/page.tsx.
  const isApartmentType = PROPERTY_TYPE_OPTIONS.find((o) => o.label === form.propertyTypeLabel)?.bucket === 'apartment';
  const isLandType = PROPERTY_TYPE_OPTIONS.find((o) => o.label === form.propertyTypeLabel)?.bucket === 'land';
  const isCommercialType = PROPERTY_TYPE_OPTIONS.find((o) => o.label === form.propertyTypeLabel)?.bucket === 'commercial';
  const offersPayment = form.type === 'sale' && !isLandType && !isCommercialType;
  const isFurnished = form.amenities.some((a) => a.toLowerCase() === 'furnished');

  // 5 majors + the seller's own local currency (see lib/currencies.ts), plus
  // whatever currency the listing already has — even an uncommon one — so
  // editing never silently drops it from the dropdown.
  const currencyOptions = Array.from(new Set([...baseCurrencyOptions, form.currency]));

  // 1 sq km = 1,000,000 sqm — form.sqm never changes when the unit toggle
  // changes, only how it's displayed/typed.
  const sqmDisplayValue = form.sqm === '' ? '' : sqmUnit === 'sqkm' ? String(Number(form.sqm) / 1_000_000) : form.sqm;
  function handleSqmChange(raw: string) {
    if (raw === '') { setForm((f) => ({ ...f, sqm: '' })); return; }
    const n = Number(raw);
    if (Number.isNaN(n)) return;
    setForm((f) => ({ ...f, sqm: String(sqmUnit === 'sqkm' ? n * 1_000_000 : n) }));
  }

  return (
    <Dialog open={Boolean(property)} onClose={onClose} labelledBy="edit-property-title" panelClassName="max-w-2xl p-6 sm:p-8">
      <div className="flex items-center justify-between mb-6">
        <h2 id="edit-property-title" className="text-xl font-bold text-slate-900">{t('Edit Property')}</h2>
        <button onClick={onClose} data-dialog-close className="text-slate-400 hover:text-slate-900 transition-colors" aria-label={t('Close')}>
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
        </button>
      </div>

      {error && (
        <p className="mb-5 rounded-lg bg-red-50 border border-red-100 text-red-600 text-sm font-semibold px-4 py-3">{t(error)}</p>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Title')}</label>
          <input
            type="text"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
            required
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-5">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('Listing Type')}</label>
            <Select
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as Property['type'] }))}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
            >
              <option value="sale">{t('For Sale')}</option>
              <option value="rent">{t('For Rent')}</option>
            </Select>
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Type')}</label>
            <Select
              value={form.propertyTypeLabel}
              onChange={(e) => setForm((f) => ({ ...f, propertyTypeLabel: e.target.value }))}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
            >
              {PROPERTY_TYPE_OPTIONS.map(({ label }) => (
                <option key={label} value={label}>{t(label)}</option>
              ))}
            </Select>
          </div>
        </div>

        {isApartmentType && (
          <div>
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

        <div className="grid sm:grid-cols-2 gap-5">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('Price')}</label>
            <div className="flex gap-2">
              <FormattedNumberInput
                value={form.price}
                onChange={(price) => setForm((f) => ({ ...f, price }))}
                className="flex-1 min-w-0 px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                required
              />
              <Select
                value={form.currency}
                onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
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
              <PriceBasisToggle value={form.priceBasis} onChange={(priceBasis) => setForm((f) => ({ ...f, priceBasis }))} />
            </div>
          )}
          {offersPayment && (
            <div className="sm:col-span-2">
              <label className="block text-sm font-bold text-slate-700 mb-2">{t('Payment options')}</label>
              <PaymentOptionsFields value={form.paymentOptions} onChange={(paymentOptions) => setForm((f) => ({ ...f, paymentOptions }))} />
            </div>
          )}
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('Country')}</label>
            <Select
              value={form.country}
              onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
            >
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.name}>{c.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('City / Location')}</label>
            <input
              type="text"
              value={form.location}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
              required
            />
          </div>
        </div>

        {property.listedOnBehalf && (
          <div className="grid sm:grid-cols-3 gap-5">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">{t('Owner name')}</label>
              <input
                type="text"
                value={form.ownerName}
                onChange={(e) => setForm((f) => ({ ...f, ownerName: e.target.value }))}
                maxLength={120}
                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">{t('Owner email')}</label>
              <input
                type="email"
                value={form.ownerEmail}
                onChange={(e) => setForm((f) => ({ ...f, ownerEmail: e.target.value }))}
                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">{t('Owner phone')}</label>
              <PhoneInput value={form.ownerPhone} onChange={(ownerPhone) => setForm((f) => ({ ...f, ownerPhone }))} />
            </div>
          </div>
        )}

        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Photos')}</label>
          <CategorizedPhotoUpload photos={form.photos} onChange={(photos) => setForm((f) => ({ ...f, photos }))} onUploadingChange={setUploadingPhotos} disabled={saving} />
          <PhotoLimitNotice photoCount={form.photos.length} />
        </div>

        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">{t('Property Video (Optional)')}</label>
          {property.videoUrl && !videoRemoved && (
            <div className="mb-3 max-w-md overflow-hidden rounded-xl bg-black">
              <video src={property.videoUrl} controls playsInline preload="metadata" className="w-full max-h-56 object-contain" />
            </div>
          )}
          <div className="flex items-center gap-4 p-4 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50">
            <div className="flex-shrink-0 w-12 h-12 bg-[#2ec440]/10 text-[#2ec440] rounded-lg flex items-center justify-center">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"></path></svg>
            </div>
            <div className="flex-grow min-w-0">
              <input
                key={videoInputKey}
                type="file"
                accept="video/*,.mp4,.m4v,.mov,.webm"
                disabled={saving}
                onChange={(e) => { setVideoFile(e.target.files?.[0] || null); setVideoRemoved(false); }}
                aria-label={property.videoUrl && !videoRemoved ? t('Replace video') : t('Add a video')}
                className="block w-full text-sm text-slate-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-[#2ec440]/10 file:text-[#2ec440] hover:file:bg-[#2ec440]/20 transition-colors"
              />
              {videoFile && <p className="text-xs text-slate-500 mt-2 truncate">{t('Selected')}: {videoFile.name}</p>}
            </div>
          </div>
          {((property.videoUrl && !videoRemoved) || videoFile) && (
            <button
              type="button"
              disabled={saving}
              onClick={() => { setVideoFile(null); setVideoRemoved(true); setVideoInputKey((n) => n + 1); }}
              className="mt-2 text-sm font-semibold text-red-600 hover:underline disabled:opacity-50"
            >
              {t('Remove video')}
            </button>
          )}
        </div>

        <div className="grid sm:grid-cols-3 gap-5">
          {!isLandType && !isCommercialType && (
          <>
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('Bedrooms')}</label>
            <FormattedNumberInput
              value={form.bedrooms}
              onChange={(value) => setForm((f) => ({ ...f, bedrooms: value }))}
              maxDecimals={0}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('Bathrooms')}</label>
            <FormattedNumberInput
              value={form.bathrooms}
              onChange={(value) => setForm((f) => ({ ...f, bathrooms: value }))}
              maxDecimals={0}
              className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
            />
          </div>
          </>
          )}
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2">{t('Size')}</label>
            <div className="flex gap-2">
              <FormattedNumberInput
                value={sqmDisplayValue}
                onChange={handleSqmChange}
                maxDecimals={sqmUnit === 'sqkm' ? 6 : 2}
                placeholder={sqmUnit === 'sqkm' ? t('e.g. 0.5') : t('e.g. 450')}
                className="flex-1 min-w-0 px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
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
        </div>

        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">{t('Description')}</label>
          <textarea
            rows={4}
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors resize-none"
          />
        </div>

        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">{isLandType ? t('Land features') : isCommercialType ? t('Features') : t('Amenities')}</label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-4 border border-slate-200 rounded-xl">
            {(isLandType ? LAND_FEATURE_OPTIONS : isCommercialType ? COMMERCIAL_FEATURE_OPTIONS : AMENITY_OPTIONS.filter((label) => !(isApartmentType && label === 'Furnished'))).map((label) => (
              <label key={label} className="flex items-center gap-2 text-sm text-slate-700 font-medium cursor-pointer">
                <input type="checkbox" checked={form.amenities.includes(label)} onChange={() => toggleAmenity(label)} className="accent-[#2ec440] w-4 h-4 cursor-pointer" />
                {t(label)}
              </label>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 pt-2">
          <button type="submit" disabled={saving || uploadingPhotos} className="flex-1 bg-slate-900 hover:bg-[#2ec440] text-white font-bold py-3.5 rounded-xl transition-colors shadow-lg disabled:opacity-60">
            {uploadingVideo ? t('Uploading video…') : saving ? t('Saving…') : t('Save Changes')}
          </button>
          <button type="button" onClick={onClose} className="px-6 py-3.5 rounded-xl border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 transition-colors">
            {t('Cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function toFormState(property: Property | null) {
  // The backend only ever stores the bucket (house/apartment/land), so which
  // specific label (e.g. "Villa" vs "House") the seller originally picked
  // isn't recoverable — default to that bucket's first/plainest label.
  // A label no longer offered (older listings posted as plain "Commercial") falls back to its bucket's first label.
  const knownLabel = PROPERTY_TYPE_OPTIONS.some((o) => o.label === property?.propertyLabel) ? property?.propertyLabel : undefined;
  const propertyTypeLabel = knownLabel ?? PROPERTY_TYPE_OPTIONS.find((o) => o.bucket === (property?.propertyType ?? 'house'))?.label ?? 'House';
  // Preserved as-is, whatever it is — the currency dropdown always includes
  // the listing's actual current value (see currencyOptions above), so this
  // no longer needs to coerce an unrecognized currency down to USD.
  const currency = (property?.currency ?? 'USD').replace(/\/month$/, '');
  return {
    title: property?.title ?? '',
    description: property?.description ?? '',
    price: property ? String(property.price) : '',
    currency,
    location: property?.location ?? '',
    city: property?.city ?? '',
    country: property ? getPropertyCountry(property).name : COUNTRY_OPTIONS[0].name,
    bedrooms: property ? String(property.bedrooms) : '',
    bathrooms: property ? String(property.bathrooms) : '',
    sqm: property ? String(property.sqm) : '',
    photos: property ? toPhotos(property) : [],
    type: (property?.type ?? 'sale') as Property['type'],
    propertyTypeLabel,
    amenities: property?.amenities ?? [],
    paymentOptions: toPaymentOptionsState(property?.paymentOptions) as PaymentOptionsState,
    priceBasis: (property?.priceBasis === 'per_sqm' ? 'per_sqm' : 'total') as 'total' | 'per_sqm',
    floors: property?.floors ? String(property.floors) : '',
    parkingSpaces: property?.parkingSpaces ? String(property.parkingSpaces) : '',
    ownerName: property?.ownerName ?? '',
    ownerEmail: property?.ownerEmail ?? '',
    ownerPhone: property?.ownerPhone ?? '',
  };
}

/** Property.photos is looser than the upload form needs ({url, category?:
 *  string} — seeded data isn't guaranteed to use a category we recognize),
 *  and older/seeded properties may only have galleryImages or a single
 *  imageUrl with no photos array at all — bucket those into a starting
 *  category (first photo as the presumed exterior front shot, the rest as
 *  "Other Room") so nothing already there is lost when the form opens;
 *  the seller can freely re-sort by removing and re-adding into the right
 *  slot. */
function toPhotos(property: Property): CategorizedPhoto[] {
  if (property.photos?.length) {
    return property.photos.map((p, i) => ({
      url: p.url,
      category: p.category && isPhotoCategory(p.category) ? p.category : i === 0 ? 'exterior_front' : 'interior_other',
    }));
  }

  const fallbackImages = property.galleryImages?.length ? property.galleryImages : [property.imageUrl];
  return fallbackImages.map((url, i) => ({ url, category: i === 0 ? 'exterior_front' : 'interior_other' }));
}
