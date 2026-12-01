import { User } from 'firebase/auth';
import { SubscriptionPlan, UserSubscription } from '../types/operations';

export const ADMIN_EMAIL = 'ammarthaqif.ar@gmail.com';
export const FREE_DSV_ACTIVITY_LIMIT = 30;
const ENTITLEMENT_PREFIX = 'riglookahead_entitlement_v1_';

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

  // Unpaid / unauthenticated / revoked: purge SW & cached offline app shell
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
