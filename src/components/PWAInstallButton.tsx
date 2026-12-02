import React, { useState } from 'react';
import { CheckCircle2, Download, Lock, MonitorSmartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  hasPaidSubscription: boolean;
  isDeviceRegistered: boolean;
  isAdmin: boolean;
  registeredDeviceCount: number;
  maxDevices: number;
  onOpenSubscriptionModal: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  hasPaidSubscription,
  isDeviceRegistered,
  isAdmin,
  registeredDeviceCount,
  maxDevices,
  onOpenSubscriptionModal,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const canInstallOffline = isAdmin || (hasPaidSubscription && isDeviceRegistered);

  if (isInstalled) {
    if (!canInstallOffline) {
      return (
        <button
          type="button"
          onClick={onOpenSubscriptionModal}
          className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5" />
          Offline Locked
        </button>
      );
    }
    return null;
  }

  if (!hasPaidSubscription && !isAdmin) {
    return (
      <button
        type="button"
        onClick={onOpenSubscriptionModal}
        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-amber-500/50 hover:text-amber-600 dark:hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        title="Paid subscription required to download and install the offline app"
      >
        <Lock className="w-3.5 h-3.5 text-amber-500" />
        Offline App (Pro)
      </button>
    );
  }

  if (!isDeviceRegistered && !isAdmin) {
    const slotsFull = registeredDeviceCount >= maxDevices;
    return (
      <button
        type="button"
        onClick={onOpenSubscriptionModal}
        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          slotsFull
            ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
            : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 hover:bg-amber-500/20'
        }`}
        title={
          slotsFull
            ? `Device limit reached (${registeredDeviceCount}/${maxDevices}). Manage devices to free a slot.`
            : `Register this device (${registeredDeviceCount}/${maxDevices} used) to enable offline installation.`
        }
      >
        {slotsFull ? (
          <Lock className="w-3.5 h-3.5" />
        ) : (
          <MonitorSmartphone className="w-3.5 h-3.5" />
        )}
        {slotsFull
          ? `Device Limit (${registeredDeviceCount}/${maxDevices})`
          : `Register Device (${registeredDeviceCount}/${maxDevices})`}
      </button>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        Install Offline App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 shadow-xl">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Install RigLookahead Pro on iOS
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                1. Tap the <strong>Share</strong> icon in Safari.<br />
                2. Select <strong>Add to Home Screen</strong> for offline rig access.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-md bg-slate-900 dark:bg-slate-100 py-2 text-xs font-semibold text-white dark:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpenSubscriptionModal}
      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
    >
      <CheckCircle2 className="w-3.5 h-3.5" />
      Offline Licensed
    </button>
  );
};
