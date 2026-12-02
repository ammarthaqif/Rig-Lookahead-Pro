import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Laptop,
  Lock,
  LogIn,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  redeemLicenseKey,
  registerOfflineDevice,
  unregisterOfflineDevice,
} from '../storage/firebaseSync';
import {
  ADMIN_EMAIL,
  getEffectiveMaxDevices,
  getPlanLabel,
  hasActiveOfflineSubscription,
  isAdminUser,
  isCurrentDeviceRegistered,
  LocalDeviceInfo,
} from '../storage/offlineEntitlement';
import { UserSubscription } from '../types/operations';
import { formatShortDate } from '../utils/dateUtils';

interface SubscriptionModalProps {
  user: User | null;
  subscription: UserSubscription | null;
  localDevice: LocalDeviceInfo;
  isOnline: boolean;
  onSignInGoogle: () => void;
  onSignOut?: () => void;
  onUpdateLocalDeviceLabel: (label: string) => void;
  onSubscriptionActivated: (sub: UserSubscription) => void;
  onClose: () => void;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  user,
  subscription,
  localDevice,
  isOnline,
  onSignInGoogle,
  onSignOut,
  onUpdateLocalDeviceLabel,
  onSubscriptionActivated,
  onClose,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [licenseInput, setLicenseInput] = useState('');
  const [deviceLabelInput, setDeviceLabelInput] = useState(localDevice.label);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [deviceBusyId, setDeviceBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const isAdmin = isAdminUser(user);
  const isLicensed = hasActiveOfflineSubscription(subscription, user);
  const maxDevices = getEffectiveMaxDevices(subscription, user);
  const registeredDevices = subscription?.registeredDevices || [];
  const isDeviceRegisteredHere = isCurrentDeviceRegistered(
    subscription,
    user,
    localDevice.id
  );
  const canUseOfflineHere = isAdmin || (isLicensed && isDeviceRegisteredHere);
  const slotsFull = !isAdmin && isLicensed && registeredDevices.length >= maxDevices;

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
        `Activated ${getPlanLabel(updated.plan)} (${updated.maxDevices} offline device slot${updated.maxDevices === 1 ? '' : 's'})! Register this device below to install the offline app.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to activate license key.');
    } finally {
      setIsRedeeming(false);
    }
  };

  const handleRegisterCurrentDevice = async () => {
    if (!user) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setDeviceBusyId(localDevice.id);
    try {
      const label = deviceLabelInput.trim() || localDevice.label;
      onUpdateLocalDeviceLabel(label);
      const updated = await registerOfflineDevice(user, {
        id: localDevice.id,
        label,
        platform: localDevice.platform,
      });
      onSubscriptionActivated(updated);
      setSuccessMsg(
        `"${label}" is now registered (${updated.registeredDevices.length}/${getEffectiveMaxDevices(updated, user)} slots used). Offline installation is unlocked on this device.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register this device.');
    } finally {
      setDeviceBusyId(null);
    }
  };

  const handleRemoveDevice = async (deviceId: string, label: string) => {
    if (!user) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setDeviceBusyId(deviceId);
    try {
      const updated = await unregisterOfflineDevice(user, deviceId);
      if (updated) {
        onSubscriptionActivated(updated);
        setSuccessMsg(
          deviceId === localDevice.id
            ? `Unregistered this device ("${label}"). Offline caching has been disabled on this browser.`
            : `Removed "${label}" (${updated.registeredDevices.length}/${getEffectiveMaxDevices(updated, user)} slots used).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove registered device.');
    } finally {
      setDeviceBusyId(null);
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
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1520] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2">
            {canUseOfflineHere ? (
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

        <div className="p-5 space-y-4 text-xs overflow-y-auto">
          {/* Entitlement Banner */}
          {isLicensed ? (
            <div
              className={`rounded-lg border p-3.5 space-y-1.5 ${
                canUseOfflineHere
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-amber-500/40 bg-amber-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 font-bold ${
                    canUseOfflineHere
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {canUseOfflineHere ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <MonitorSmartphone className="w-4 h-4" />
                  )}
                  {isAdmin
                    ? 'Administrator License Active'
                    : `${getPlanLabel(subscription!.plan)} — Active`}
                </span>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    canUseOfflineHere
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {isAdmin
                    ? 'Unlimited Devices'
                    : canUseOfflineHere
                      ? `Device Active (${registeredDevices.length}/${maxDevices})`
                      : `Device Not Registered (${registeredDevices.length}/${maxDevices})`}
                </span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {canUseOfflineHere
                  ? 'This workstation is registered and licensed to download, cache, and install RigLookahead Pro for offline operations.'
                  : 'Your subscription is active, but offline installation requires registering this workstation within your package device limit below.'}
              </p>
              {subscription && !isAdmin && (
                <div className="pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {subscription.expiresAt
                    ? `Valid until: ${formatShortDate(subscription.expiresAt.slice(0, 10))} · `
                    : 'Lifetime · '}
                  Max Rigs: {subscription.maxRigs} · Max Offline Devices: {maxDevices}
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
                to unlock unlimited operations, backup import/export, and offline device installation.
              </p>
              <div className="pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Device limits: Pro Monthly (1 device) · Pro Annual (2 devices) · Rig Enterprise (5 devices)
              </div>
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
                  Licenses and registered offline devices are tied securely to your verified account.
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

          {/* Offline Device Registration Panel for Paid Non-Admin Users */}
          {user && isLicensed && !isAdmin && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <Laptop className="w-3.5 h-3.5 text-amber-500" />
                  Registered Offline Devices
                </div>
                <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {registeredDevices.length} / {maxDevices} slot{maxDevices === 1 ? '' : 's'} used
                </span>
              </div>

              {/* Current Workstation Control */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111A] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    This Workstation ({localDevice.platform})
                  </span>
                  {isDeviceRegisteredHere ? (
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      Registered
                    </span>
                  ) : (
                    <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      Not Registered
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={deviceLabelInput}
                    maxLength={80}
                    disabled={deviceBusyId !== null}
                    onChange={(e) => setDeviceLabelInput(e.target.value)}
                    placeholder="e.g. Rig Alpha DSV Laptop"
                    className="flex-1 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
                  />
                  {isDeviceRegisteredHere ? (
                    <button
                      type="button"
                      disabled={!isOnline || deviceBusyId !== null}
                      onClick={() => void handleRemoveDevice(localDevice.id, localDevice.label)}
                      className="inline-flex items-center justify-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] font-bold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      {deviceBusyId === localDevice.id ? 'Removing...' : 'Unregister Device'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!isOnline || deviceBusyId !== null || slotsFull}
                      onClick={() => void handleRegisterCurrentDevice()}
                      className="inline-flex items-center justify-center gap-1 rounded-md bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      {deviceBusyId === localDevice.id
                        ? 'Registering...'
                        : 'Register This Device'}
                    </button>
                  )}
                </div>

                {!isDeviceRegisteredHere && slotsFull && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-300">
                    All {maxDevices} device slot{maxDevices === 1 ? ' is' : 's are'} occupied. Remove an older device below to register this workstation.
                  </p>
                )}
              </div>

              {/* Registered Device List */}
              {registeredDevices.length > 0 && (
                <div className="space-y-1.5">
                  {registeredDevices.map((dev) => {
                    const isHere = dev.id === localDevice.id;
                    return (
                      <div
                        key={dev.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111A] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100 truncate">
                            <span className="truncate">{dev.label}</span>
                            {isHere && (
                              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 shrink-0">
                                This Device
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {dev.platform} · Registered{' '}
                            {dev.registeredAt ? formatShortDate(dev.registeredAt.slice(0, 10)) : '—'}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!isOnline || deviceBusyId !== null}
                          onClick={() => void handleRemoveDevice(dev.id, dev.label)}
                          className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer shrink-0"
                          title="Remove device slot"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Direct Install CTA when licensed AND device registered (or Admin) */}
          {canUseOfflineHere && !isInstalled && (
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
