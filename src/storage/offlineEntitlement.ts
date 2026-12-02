import { User } from 'firebase/auth';
import { SubscriptionPlan, UserSubscription } from '../types/operations';

export const ADMIN_EMAIL = 'ammarthaqif.ar@gmail.com';
export const FREE_DSV_ACTIVITY_LIMIT = 30;
const ENTITLEMENT_PREFIX = 'riglookahead_entitlement_v1_';
const LOCAL_DEVICE_STORAGE_KEY = 'riglookahead_device_id_v1';

export const PACKAGE_DEFAULT_MAX_DEVICES: Record<SubscriptionPlan, number> = {
  free: 0,
  pro_monthly: 1,
  pro_annual: 2,
  rig_enterprise: 5,
};

export interface LocalDeviceInfo {
  id: string;
  label: string;
  platform: string;
}

let swRegisteredInSession = false;

export function isAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === ADMIN_EMAIL);
}

export function isAdminUser(user: User | null): boolean {
  return Boolean(user && user.emailVerified && isAdminEmail(user.email));
}

export function getPlanLabel(plan: SubscriptionPlan): string {
  switch (plan) {
    case 'pro_monthly':
      return 'Pro Monthly';
    case 'pro_annual':
      return 'Pro Annual';
    case 'rig_enterprise':
      return 'Rig Enterprise';
    default:
      return 'Free (Online Only)';
  }
}

export function getDefaultMaxDevicesForPlan(plan: SubscriptionPlan): number {
  return PACKAGE_DEFAULT_MAX_DEVICES[plan] ?? 0;
}

export function getEffectiveMaxDevices(
  sub: UserSubscription | null,
  user: User | null
): number {
  if (isAdminUser(user)) return 999;
  if (!sub || sub.plan === 'free') return 0;
  if (typeof sub.maxDevices === 'number' && Number.isFinite(sub.maxDevices)) {
    return Math.max(0, Math.min(50, Math.round(sub.maxDevices)));
  }
  return getDefaultMaxDevicesForPlan(sub.plan);
}

function detectPlatformSummary(): { os: string; browser: string } {
  if (typeof navigator === 'undefined') {
    return { os: 'Workstation', browser: 'Browser' };
  }
  const ua = navigator.userAgent || '';
  let os = 'Workstation';
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
    os = 'iPadOS';
  } else if (/iPhone/i.test(ua)) {
    os = 'iPhone';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return { os, browser };
}

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dev-${crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)}`;
  }
  const bytes = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `dev-${hex}`;
}

export function getOrCreateLocalDeviceInfo(): LocalDeviceInfo {
  const { os, browser } = detectPlatformSummary();
  const fallback: LocalDeviceInfo = {
    id: generateDeviceId(),
    label: `${os} (${browser})`,
    platform: `${os} · ${browser}`,
  };

  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(LOCAL_DEVICE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalDeviceInfo>;
      if (
        typeof parsed.id === 'string' &&
        /^[a-zA-Z0-9_-]{8,64}$/.test(parsed.id) &&
        typeof parsed.label === 'string' &&
        parsed.label.trim().length > 0
      ) {
        return {
          id: parsed.id,
          label: parsed.label.trim().slice(0, 80),
          platform:
            typeof parsed.platform === 'string' && parsed.platform.trim().length > 0
              ? parsed.platform.trim().slice(0, 60)
              : `${os} · ${browser}`,
        };
      }
    }
    window.localStorage.setItem(LOCAL_DEVICE_STORAGE_KEY, JSON.stringify(fallback));
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveLocalDeviceLabel(label: string): LocalDeviceInfo {
  const current = getOrCreateLocalDeviceInfo();
  const trimmed = label.trim().slice(0, 80) || current.platform;
  const updated: LocalDeviceInfo = {
    ...current,
    label: trimmed,
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_DEVICE_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota issues
    }
  }
  return updated;
}

export function isSubscriptionExpired(expiresAt: string | null | undefined): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt);
  if (Number.isNaN(ms)) return false;
  return ms <= Date.now();
}

export function hasActiveOfflineSubscription(
  sub: UserSubscription | null,
  user: User | null
): boolean {
  if (isAdminUser(user)) return true;
  if (!user || !sub) return false;
  if (sub.plan === 'free') return false;
  if (!sub.offlineEnabled) return false;
  if (sub.status !== 'active' && sub.status !== 'trial') return false;
  if (isSubscriptionExpired(sub.expiresAt)) return false;
  return true;
}

export function isCurrentDeviceRegistered(
  sub: UserSubscription | null,
  user: User | null,
  deviceId: string
): boolean {
  if (isAdminUser(user)) return true;
  if (!hasActiveOfflineSubscription(sub, user) || !sub || !deviceId) return false;
  const maxDevices = getEffectiveMaxDevices(sub, user);
  if (maxDevices <= 0) return false;
  const devices = Array.isArray(sub.registeredDevices) ? sub.registeredDevices : [];
  if (devices.length > maxDevices) return false;
  return devices.some((d) => d.id === deviceId);
}

export function canUseOfflineOnThisDevice(
  sub: UserSubscription | null,
  user: User | null,
  deviceId: string
): boolean {
  if (isAdminUser(user)) return true;
  return hasActiveOfflineSubscription(sub, user) && isCurrentDeviceRegistered(sub, user, deviceId);
}

export function saveVerifiedEntitlementCache(
  user: User,
  sub: UserSubscription | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${ENTITLEMENT_PREFIX}${user.uid}`;
    if (sub && hasActiveOfflineSubscription(sub, user)) {
      window.localStorage.setItem(key, JSON.stringify(sub));
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota issues
  }
}

export function loadVerifiedEntitlementCache(uid: string): UserSubscription | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${ENTITLEMENT_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserSubscription;
    if (parsed.uid !== uid) return null;
    if (isSubscriptionExpired(parsed.expiresAt)) {
      window.localStorage.removeItem(`${ENTITLEMENT_PREFIX}${uid}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearEntitlementCache(uid?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid) {
      window.localStorage.removeItem(`${ENTITLEMENT_PREFIX}${uid}`);
      return;
    }
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(ENTITLEMENT_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage issues
  }
}

export async function syncOfflineServiceWorker(allowed: boolean): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  if (allowed) {
    if (swRegisteredInSession) return;
    try {
      const { registerSW } = await import('virtual:pwa-register');
      registerSW({ immediate: true });
      swRegisteredInSession = true;
    } catch {
      // Dev mode or registration unavailable
    }
    return;
  }

  // Unpaid / unauthenticated / unregistered / revoked: purge SW & cached offline app shell
  swRegisteredInSession = false;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((reg) => reg.unregister()));
  } catch {
    // Ignore SW unregister errors
  }

  try {
    if ('caches' in window) {
      const cacheKeys = await caches.keys();
      await Promise.all(cacheKeys.map((key) => caches.delete(key)));
    }
  } catch {
    // Ignore CacheStorage errors
  }
}
