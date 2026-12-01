import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { redeemLicenseKey } from '../storage/firebaseSync';
import {
  ADMIN_EMAIL,
  getPlanLabel,
  hasActiveOfflineSubscription,
  isAdminUser,
} from '../storage/offlineEntitlement';
import { UserSubscription } from '../types/operations';
import { formatShortDate } from '../utils/dateUtils';

interface SubscriptionModalProps {
  user: User | null;
  subscription: UserSubscription | null;
  isOnline: boolean;
  onSignInGoogle: () => void;
  onSignOut?: () => void;
  onSubscriptionActivated: (sub: UserSubscription) => void;
  onClose: () => void;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  user,
  subscription,
  isOnline,
  onSignInGoogle,
  onSignOut,
  onSubscriptionActivated,
  onClose,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [licenseInput, setLicenseInput] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const isAdmin = isAdminUser(user);
  const isLicensed = hasActiveOfflineSubscription(subscription, user);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsRedeeming(true);
    try {
      const updated = await redeemLicenseKey(user, licenseInput);
      onSubscriptionActivated(updated);
      setLicenseInput('');
      setSuccessMsg(
        `Activated ${getPlanLabel(updated.plan)}! Offline app download & install is now unlocked.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to activate license key.');
    } finally {
      setIsRedeeming(false);
    }
  };

  const handleCopyAccountInfo = async () => {
    if (!user) return;
    const text = `Email: ${user.email || ''}\nUID: ${user.uid}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1520] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            {isLicensed ? (
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
            ) : (
              <Lock className="w-4 h-4 text-amber-500" />
            )}
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Offline App &amp; Subscription Licensing
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Entitlement Banner */}
          {isLicensed ? (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  {isAdmin
                    ? 'Administrator License Active'
                    : `${getPlanLabel(subscription!.plan)} — Active`}
                </span>
                <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Offline App Unlocked
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Your account is licensed to download, cache, and install RigLookahead Pro for
                100% offline offshore/land rig operations.
              </p>
              {subscription?.expiresAt && !isAdmin && (
                <div className="pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Valid until: {formatShortDate(subscription.expiresAt.slice(0, 10))} · Max Rigs:{' '}
                  {subscription.maxRigs}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-300">
                <Lock className="w-4 h-4" />
                Paid Subscription Required for Full Features &amp; Offline App
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Free accounts operate in online mode only, are capped at 30 DSV Input Sheet rows,
                and have campaign JSON backup import/export disabled. Upgrade to a paid subscription
                to unlock unlimited operations, backup import/export, and offline PWA installation.
              </p>
            </div>
          )}

          {/* Sign-In Required or Account Summary */}
          {!user ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Sign in with Gmail to verify subscription
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Licenses and offline entitlements are tied securely to your verified account.
                </div>
              </div>
              <button
                type="button"
                disabled={!isOnline}
                onClick={onSignInGoogle}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign in (Gmail)
              </button>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Signed-in Account
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {user.email}
                </div>
                <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  UID: {user.uid}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyAccountInfo()}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                >
                  {copiedEmail ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-500" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy ID
                    </>
                  )}
                </button>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={() => {
                      onSignOut();
                      onClose();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3 h-3" />
                    Sign out
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Direct Install CTA when licensed */}
          {isLicensed && !isInstalled && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Install Offline Rig App
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isInstallable
                    ? 'Ready to install onto your workstation or tablet.'
                    : isIOS
                      ? 'In Safari: tap Share → Add to Home Screen.'
                      : 'Offline cache is active. Use browser menu → Install app if available.'}
                </div>
              </div>
              {isInstallable && (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Install Now
                </button>
              )}
            </div>
          )}

          {/* License Key Redemption Form */}
          {user && !isAdmin && (
            <form onSubmit={(e) => void handleRedeem(e)} className="space-y-2.5">
              <label className="block font-semibold text-slate-800 dark:text-slate-200">
                Activate / Renew with License Key
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={licenseInput}
                    onChange={(e) => setLicenseInput(e.target.value.toUpperCase())}
                    placeholder="RLP-XXXX-XXXX"
                    disabled={!isOnline || isRedeeming}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-2 font-mono text-xs font-semibold uppercase text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!isOnline || isRedeeming || licenseInput.trim().length < 6}
                  className="rounded-md bg-slate-900 dark:bg-amber-500 px-4 py-2 text-xs font-bold text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isRedeeming ? 'Activating...' : 'Activate Key'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Need a paid subscription or license key? Share your Gmail or UID above with the
                administrator ({ADMIN_EMAIL}) for instant activation.
              </p>
            </form>
          )}

          {errorMsg && (
            <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              {successMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
