"use client";

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useCurrentCountry } from '@/lib/geo/useCurrentCountry';
import PasswordInput from '@/components/shared/PasswordInput';
import PasswordChecklist from '@/components/shared/PasswordChecklist';
import { PASSWORD_MIN_LENGTH, passwordIsAcceptable } from '@/lib/passwordRules';
import PhoneInput from '@/components/shared/PhoneInput';
import AddressInput from '@/components/shared/AddressInput';
import Dialog from '@/components/Dialog';
import { FREE_PLAN_PRICE, PLAN_LABELS, PLAN_PRICES, type PlanTier } from '@/lib/postingPlans/types';
import { createSellerFreeCheckout, createSubscribeCheckout } from '@/lib/postingPlans/api';
import { redeemAccessCode } from '@/lib/accessCodes/api';
import { AccessCodeField } from '@/components/postingPlans/RedeemAccessCode';
import { usePlanMoney } from '@/lib/postingPlans/usePlanMoney';
import Select from "@/components/shared/Select";
import { useLanguage } from '@/lib/i18n/language';
import { useIsNativeIosApp } from '@/lib/nativeApp';
import CheckYourEmail from '@/components/auth/CheckYourEmail';
import { IosOwnerGate } from "@/components/OwnerToolsNotice";

function isPlanTier(value: string | null): value is PlanTier {
  return value === 'free' || value === 'silver' || value === 'gold' || value === 'diamond';
}

function isPaidTier(value: PlanTier | null): value is Exclude<PlanTier, 'free'> {
  return value === 'silver' || value === 'gold' || value === 'diamond';
}

function BecomeASellerForm() {
  const { show } = usePlanMoney();
  const { t } = useLanguage();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { token, signup, logout, isLoggedIn, isAuthReady, account } = useAuth();
  // Best-effort, silent — never a visible field on this form. Sellers are actually scoped by
  // their properties' country, not this (see access-service's adminUsers.ts), but there's no
  // reason to leave it off the account when address is already being sent the same way.
  const detectedCountry = useCurrentCountry();
  const planParam = searchParams.get('plan');
  // Only set when a plan was actually passed in (e.g. from /sell) — a visitor
  // reaching this page some other way  gets no plan badge and the original unconditional /manager
  // redirect, same as before /sell started passing ?plan=.
  const selectedTier = isPlanTier(planParam) ? planParam : null;
  // The iPhone app does not sell plans (App Store rule 3.1.1): there, signing up as a seller always uses the free plan.
  const iosApp = useIsNativeIosApp();
  const paidTier = !iosApp && isPaidTier(selectedTier) ? selectedTier : null;

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [sellerType, setSellerType] = useState<'owner' | 'agent'>('owner');
  const [companyName, setCompanyName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  // An access code from the emailed link (?code=) or typed in; when present it is applied instead of paying.
  const [accessCode, setAccessCode] = useState(searchParams.get('code') ?? '');
  const wantsCode = searchParams.get('redeem') === '1';
  // The iOS app does not take access codes (App Store rule 3.1.1); a code in the link is ignored there.
  const usingCode = !iosApp && accessCode.trim() !== '';
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // Signed up, waiting for the emailed link; it brings them back here, signed in, with the same plan chosen.
  const [confirmSent, setConfirmSent] = useState<{ email: string; emailSent: boolean; next: string } | null>(null);
  // Stripe not configured server-side — fall back to the existing simulated
  // checkout instead of erroring, same "unset key = demo mode" convention as
  // WORLD_LABS_API_KEY / GEMINI_API_KEY elsewhere in this app.
  const [demoMode, setDemoMode] = useState(false);

  // After subscribing, the seller signs in again and lands on Manager Portal
  // with their new seller role loaded fresh.
  const goToLogin = () => {
    logout();
    router.replace(`/login?redirect=${encodeURIComponent('/manager')}`);
  };

  const proceedPastAccountCreation = async (freshToken: string) => {
    if (usingCode) {
      // The code replaces payment: it makes this account a seller on the code's plan for its days.
      const redeemed = await redeemAccessCode(freshToken, accessCode);
      if (!redeemed.ok) {
        setError(t("Your account is ready, but the access code couldn't be applied: {error}", { error: redeemed.error }));
        setSubmitting(false);
        return;
      }
      goToLogin();
      return;
    }
    if (!paidTier) {
      // Free tier is fully self-serve, no Stripe involved — grants seller_manager immediately.
      const result = await createSellerFreeCheckout(freshToken);
      if (!result.ok) {
        setError(result.error);
        setSubmitting(false);
        return;
      }
      goToLogin();
      return;
    }
    const redirectBase = `${window.location.origin}/sell/success`;
    const result = await createSubscribeCheckout(freshToken, paidTier, redirectBase, `${window.location.origin}/sell?canceled=true`);
    if (!result.ok) {
      setError(result.error);
      setSubmitting(false);
      return;
    }
    if ('demo' in result) {
      setDemoMode(true);
      setSubmitting(false);
      return;
    }
    if ('updated' in result) {
      // Only reachable if this account already had a live paid subscription (e.g. a past
      // seller who canceled and is re-subscribing to a different tier) — applied in place with
      // no Stripe redirect, so just pick up the new role like the free-tier path does.
      goToLogin();
      return;
    }
    window.location.href = result.url;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    if (!termsAccepted) {
      setError(t("Please agree to HuzaEstate's seller terms to continue."));
      return;
    }
    setSubmitting(true);

    if (isLoggedIn && account && token) {
      await proceedPastAccountCreation(token);
      return;
    }

    if (password !== confirmPassword) {
      setError(t("Passwords don't match."));
      setSubmitting(false);
      return;
    }
    if (!passwordIsAcceptable(password)) {
      setError(t('Please choose a password that meets every rule listed.'));
      setSubmitting(false);
      return;
    }

    const next = `${window.location.pathname}${window.location.search}`;
    const result = await signup({ firstName, lastName, email, address, password, termsAccepted, country: detectedCountry?.name, sellerType, companyName: sellerType === 'agent' && companyName.trim() ? companyName.trim() : undefined, phone: phone.trim() || undefined, next, ...(usingCode ? { accessCode: accessCode.trim() } : {}) });
    if (!result.ok) {
      setError(result.error);
      setSubmitting(false);
      return;
    }
    if ('confirmEmail' in result) {
      setConfirmSent({ email: result.email, emailSent: result.emailSent, next });
      setSubmitting(false);
      return;
    }
    await proceedPastAccountCreation(result.token);
  };

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <svg className="w-8 h-8 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
          </svg>
          <p className="text-sm font-medium">{t('Checking your session…')}</p>
        </div>
      </div>
    );
  }

  if (demoMode && paidTier) {
    return (
      <Dialog open onClose={goToLogin} labelledBy="demo-checkout-title" panelClassName="max-w-lg p-6 sm:p-8">
        <h2 id="demo-checkout-title" className="text-lg font-black text-slate-900 mb-3">{t("Payments aren't configured yet")}</h2>
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {t("Checkout for the {plan} plan isn't available in this environment yet — no charge was made. Your account was created; an administrator can upgrade your plan manually in the meantime.", { plan: t(PLAN_LABELS[paidTier]) })}
        </div>
        <button onClick={goToLogin} className="w-full bg-slate-900 hover:bg-[#2ec440] text-white font-bold py-3 rounded-xl transition-colors">
          {t('Continue to Sign In')}
        </button>
      </Dialog>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 py-24 px-4 sm:px-6">
      <div className="w-full max-w-[500px]">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-4 w-full">
          <h1 className="text-2xl font-bold text-slate-900 leading-none">{t('Become a seller')}</h1>
          {selectedTier && (
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#2ec440]/10 text-[#2ec440] font-bold text-xs leading-none">
              {usingCode ? t('Access code: no payment needed') : paidTier ? t('Selected plan: {plan} — {price}/month', { plan: t(PLAN_LABELS[selectedTier]), price: show(PLAN_PRICES[paidTier]) }) : t('Selected plan: {plan} — {price}', { plan: t(PLAN_LABELS[selectedTier]), price: show(FREE_PLAN_PRICE) })}
            </div>
          )}
        </div>
        {paidTier && !usingCode && <p className="text-slate-500 mb-4">{t("You'll complete payment securely with Stripe next.")}</p>}

        {error && (
          <p className="mb-5 rounded-lg bg-red-50 border border-red-100 text-red-600 text-sm font-semibold px-4 py-3">
            {t(error)}
          </p>
        )}

        {confirmSent ? (
          <CheckYourEmail email={confirmSent.email} emailSent={confirmSent.emailSent} next={confirmSent.next} />
        ) : (
        <form className="space-y-5" onSubmit={handleSubmit}>
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 space-y-5">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wide">{t('Contact Information')}</h2>

            {isLoggedIn ? (
              <p className="text-sm text-slate-600">
                {t('Continuing as')} <span className="font-bold text-slate-900">{account?.name}</span> ({account?.email})
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('First Name')}</label>
                    <input
                      type="text"
                      placeholder={t('Jane')}
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Last Name')}</label>
                    <input
                      type="text"
                      placeholder={t('Doe')}
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">{t('Email Address')}</label>
                  <input
                    type="email"
                    placeholder={t('Enter your email')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">{t('Address')}</label>
                  <AddressInput value={address} onChange={setAddress} required />
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-2">{t('Are you the property owner, or a licensed agent?')}</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setSellerType('owner')}
                      className={`rounded-xl border px-4 py-3 text-sm font-bold transition-colors ${sellerType === 'owner' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
                    >
                      {t("I'm the owner")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSellerType('agent')}
                      className={`rounded-xl border px-4 py-3 text-sm font-bold transition-colors ${sellerType === 'agent' ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}
                    >
                      {t("I'm an agent/realtor")}
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">{t('This is what buyers and renters see when they message you about a listing.')}</p>
                </div>

                {sellerType === 'agent' && (
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Company / brokerage name')} <span className="font-medium text-slate-400">({t('optional')})</span></label>
                    <input
                      type="text"
                      placeholder={t('e.g. Kigali Realty Group')}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors"
                    />
                    <p className="mt-2 text-xs text-slate-400">{t('Shown on your listings. Add a logo later from your Owner Portal.')}</p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Password')}</label>
                    <PasswordInput
                      placeholder={t('Password')}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      minLength={PASSWORD_MIN_LENGTH}
                      autoComplete="new-password"
                      required
                    />
                    <PasswordChecklist password={password} />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">{t('Confirm Password')}</label>
                    <PasswordInput
                      placeholder={t('Re-enter password')}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      minLength={8}
                      autoComplete="new-password"
                      required
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">{t('Phone Number')}</label>
              <PhoneInput value={phone} onChange={setPhone} required />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-5">{t('Listing Preferences')}</h2>

            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">{t('I want to')}</label>
              <Select
                className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#2ec440]/20 focus:border-[#2ec440] transition-colors text-slate-900"
                required
                defaultValue=""
              >
                <option value="" disabled>{t('Select an option')}</option>
                <option value="sell">{t('Sell my properties')}</option>
                <option value="rent">{t('Rent out my properties')}</option>
                <option value="both">{t('Both sell and rent out properties')}</option>
              </Select>
            </div>
          </div>

          {!iosApp && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
              <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-5">{t('Access Code')}</h2>
              <AccessCodeField value={accessCode} onChange={setAccessCode} autoFocus={wantsCode} />
            </div>
          )}

          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="seller-terms"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              className="accent-[#2ec440] w-4 h-4 mt-1 cursor-pointer"
              required
            />
            <label htmlFor="seller-terms" className="text-sm text-slate-600 leading-relaxed cursor-pointer">
              {t("I agree to HuzaEstate's")} <Link href="/seller-terms" target="_blank" rel="noopener noreferrer" className="font-bold text-[#2ec440] hover:underline">{t('Seller Terms & Conditions')}</Link>.
            </label>
          </div>

          {paidTier && !usingCode && (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <span className="text-sm font-bold text-slate-700">{t('{plan} plan', { plan: t(PLAN_LABELS[paidTier]) })}</span>
              <span className="text-sm font-bold text-slate-900">{t('{price}/month', { price: show(PLAN_PRICES[paidTier]) })}</span>
            </div>
          )}

          <button type="submit" disabled={submitting || !termsAccepted} className="w-full bg-slate-900 hover:bg-[#2ec440] text-white font-bold py-3.5 rounded-xl transition-colors shadow-lg disabled:opacity-60 disabled:cursor-not-allowed">
            {submitting ? t('Submitting…') : usingCode ? t('Apply Code & Create Seller Account') : paidTier ? t('Continue to Payment') : t('Create Seller Account')}
          </button>
        </form>
        )}

        {!isLoggedIn && !confirmSent && (
          <p className="mt-6 text-center text-slate-500 text-sm">
            {t('Already have an account?')}{' '}
            <Link
              href={`/login?redirect=${encodeURIComponent(`/become-a-seller${planParam ? `?plan=${planParam}` : ''}`)}`}
              className="font-bold text-[#2ec440] hover:text-[#28b039] transition-colors"
            >
              {t('Sign in')}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

function BecomeASellerFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-3 text-slate-400">
        <svg className="w-8 h-8 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
        </svg>
      </div>
    </div>
  );
}

export default function BecomeASellerPage() {
  return (
    <IosOwnerGate>
      <Suspense fallback={<BecomeASellerFallback />}>
        <BecomeASellerForm />
      </Suspense>
    </IosOwnerGate>
  );
}
