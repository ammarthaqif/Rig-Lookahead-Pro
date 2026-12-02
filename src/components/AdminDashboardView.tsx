import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Laptop,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  adminCreateLicenseKey,
  adminDeleteLicenseKey,
  adminRemoveUserDevice,
  adminRevokeLicenseKey,
  adminUpsertUserSubscription,
  fetchAdminLicenses,
  fetchAdminUsersAndSubscriptions,
} from '../storage/firebaseSync';
import {
  getDefaultMaxDevicesForPlan,
  getEffectiveMaxDevices,
  getPlanLabel,
  isAdminEmail,
  isSubscriptionExpired,
} from '../storage/offlineEntitlement';
import {
  AdminUserDirectoryEntry,
  LicenseKeyRecord,
  RegisteredDevice,
  SubscriptionPlan,
  SubscriptionStatus,
} from '../types/operations';
import { formatShortDate } from '../utils/dateUtils';

interface AdminDashboardViewProps {
  adminUser: User;
  isOnline: boolean;
}

type AdminSubTab = 'users' | 'licenses';
type UserFilterMode = 'all' | 'paid' | 'trial' | 'free' | 'blocked';

interface EditTargetState {
  uid: string;
  email: string;
  displayName: string;
  plan: SubscriptionPlan;
  status: SubscriptionStatus;
  offlineEnabled: boolean;
  maxRigs: number;
  maxDevices: number;
  registeredDevices: RegisteredDevice[];
  expiresDate: string; // YYYY-MM-DD or '' for no expiry
  licenseKey: string;
  notes: string;
  isNewUid?: boolean;
}

function addDaysToIsoDate(days: number): string {
  const d = new Date(Date.now() + days * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  adminUser,
  isOnline,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('users');
  const [users, setUsers] = useState<AdminUserDirectoryEntry[]>([]);
  const [licenses, setLicenses] = useState<LicenseKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilterMode>('all');

  // Edit User Modal
  const [editTarget, setEditTarget] = useState<EditTargetState | null>(null);
  const [savingUser, setSavingUser] = useState(false);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);

  // New License Form
  const [newKeyPlan, setNewKeyPlan] =
    useState<Exclude<SubscriptionPlan, 'free'>>('pro_monthly');
  const [newKeyDays, setNewKeyDays] = useState<number>(30);
  const [newKeyMaxRigs, setNewKeyMaxRigs] = useState<number>(1);
  const [newKeyMaxDevices, setNewKeyMaxDevices] = useState<number>(
    getDefaultMaxDevicesForPlan('pro_monthly')
  );
  const [newKeyEmail, setNewKeyEmail] = useState('');
  const [newKeyNotes, setNewKeyNotes] = useState('');
  const [creatingKey, setCreatingKey] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!isOnline) {
      setLoading(false);
      setErrorMsg('Admin dashboard requires an online connection to query Cloud Firestore.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dirList, keyList] = await Promise.all([
        fetchAdminUsersAndSubscriptions(),
        fetchAdminLicenses(),
      ]);
      setUsers(dirList);
      setLicenses(keyList);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load admin licensing records.'
      );
    } finally {
      setLoading(false);
    }
  }, [isOnline]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const kpis = useMemo(() => {
    let activePaid = 0;
    let trials = 0;
    let blockedOrExpired = 0;
    users.forEach((entry) => {
      const sub = entry.subscription;
      if (!sub) return;
      const expired = isSubscriptionExpired(sub.expiresAt);
      if (sub.status === 'suspended' || sub.status === 'expired' || expired) {
        blockedOrExpired++;
      } else if (sub.status === 'trial' && sub.offlineEnabled) {
        trials++;
      } else if (sub.status === 'active' && sub.plan !== 'free' && sub.offlineEnabled) {
        activePaid++;
      }
    });
    const unusedKeys = licenses.filter((k) => k.status === 'unused').length;
    return {
      totalUsers: users.length,
      activePaid,
      trials,
      blockedOrExpired,
      unusedKeys,
    };
  }, [users, licenses]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((entry) => {
      const sub = entry.subscription;
      const expired = sub ? isSubscriptionExpired(sub.expiresAt) : false;
      const isPaidActive =
        Boolean(sub) &&
        sub!.status === 'active' &&
        sub!.plan !== 'free' &&
        sub!.offlineEnabled &&
        !expired;
      const isTrial = Boolean(sub) && sub!.status === 'trial' && !expired;
      const isBlocked =
        Boolean(sub) &&
        (sub!.status === 'suspended' || sub!.status === 'expired' || expired);
      const isFree = !sub || sub.plan === 'free' || sub.status === 'inactive';

      if (userFilter === 'paid' && !isPaidActive && !isAdminEmail(entry.email)) {
        return false;
      }
      if (userFilter === 'trial' && !isTrial) return false;
      if (userFilter === 'free' && (!isFree || isPaidActive || isTrial || isBlocked)) {
        return false;
      }
      if (userFilter === 'blocked' && !isBlocked) return false;

      if (!q) return true;
      return (
        entry.email.toLowerCase().includes(q) ||
        entry.displayName.toLowerCase().includes(q) ||
        entry.uid.toLowerCase().includes(q) ||
        (sub?.licenseKey || '').toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, userFilter]);

  const openEditModal = (entry: AdminUserDirectoryEntry) => {
    const sub = entry.subscription;
    setEditTarget({
      uid: entry.uid,
      email: entry.email,
      displayName: entry.displayName,
      plan: sub?.plan || 'free',
      status: sub?.status || 'inactive',
      offlineEnabled: sub ? sub.offlineEnabled : false,
      maxRigs: sub?.maxRigs || 1,
      maxDevices: sub ? getEffectiveMaxDevices(sub, null) : 0,
      registeredDevices: sub?.registeredDevices || [],
      expiresDate: sub?.expiresAt ? sub.expiresAt.slice(0, 10) : '',
      licenseKey: sub?.licenseKey || '',
      notes: sub?.notes || '',
    });
  };

  const handleSaveUserSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editTarget.uid.trim()) return;
    setSavingUser(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const expiresAtIso = editTarget.expiresDate
        ? new Date(`${editTarget.expiresDate}T23:59:59.000Z`).toISOString()
        : null;
      await adminUpsertUserSubscription(
        adminUser,
        {
          uid: editTarget.uid.trim(),
          email: editTarget.email.trim(),
          displayName: editTarget.displayName.trim(),
        },
        {
          plan: editTarget.plan,
          status: editTarget.status,
          offlineEnabled: editTarget.offlineEnabled,
          maxRigs: editTarget.maxRigs,
          maxDevices: editTarget.maxDevices,
          expiresAt: expiresAtIso,
          licenseKey: editTarget.licenseKey,
          notes: editTarget.notes,
        }
      );
      setActionMsg(`Updated subscription & offline entitlement for ${editTarget.email || editTarget.uid}.`);
      setEditTarget(null);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save subscription.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleRevokeUserDevice = async (deviceId: string, deviceLabel: string) => {
    if (!editTarget || !editTarget.uid) return;
    setRemovingDeviceId(deviceId);
    setErrorMsg(null);
    try {
      const updated = await adminRemoveUserDevice(editTarget.uid, deviceId);
      if (updated) {
        setEditTarget((curr) =>
          curr
            ? { ...curr, registeredDevices: updated.registeredDevices }
            : curr
        );
      }
      setActionMsg(
        `Revoked device "${deviceLabel}" for ${editTarget.email || editTarget.uid}.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke registered device.');
    } finally {
      setRemovingDeviceId(null);
    }
  };

  const handleQuickGrantOrRevoke = async (
    entry: AdminUserDirectoryEntry,
    grant: boolean
  ) => {
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await adminUpsertUserSubscription(
        adminUser,
        {
          uid: entry.uid,
          email: entry.email,
          displayName: entry.displayName,
        },
        grant
          ? {
              plan: 'pro_monthly',
              status: 'active',
              offlineEnabled: true,
              maxRigs: entry.subscription?.maxRigs || 1,
              maxDevices:
                entry.subscription && entry.subscription.maxDevices > 0
                  ? entry.subscription.maxDevices
                  : getDefaultMaxDevicesForPlan('pro_monthly'),
              expiresAt: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
              licenseKey: entry.subscription?.licenseKey || 'ADMIN-DIRECT',
              notes: entry.subscription?.notes || 'Activated via Admin Quick Grant',
            }
          : {
              plan: 'free',
              status: 'suspended',
              offlineEnabled: false,
              maxRigs: 1,
              maxDevices: 0,
              expiresAt: entry.subscription?.expiresAt || null,
              licenseKey: entry.subscription?.licenseKey || '',
              notes: entry.subscription?.notes || 'Offline access revoked by Admin',
            }
      );
      setActionMsg(
        grant
          ? `Granted 30-day Pro + Offline App access to ${entry.email}.`
          : `Revoked offline access for ${entry.email}.`
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update subscription.');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingKey(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const created = await adminCreateLicenseKey(adminUser, {
        plan: newKeyPlan,
        durationDays: newKeyDays,
        maxRigs: newKeyMaxRigs,
        maxDevices: newKeyMaxDevices,
        issuedToEmail: newKeyEmail,
        notes: newKeyNotes,
      });
      setNewKeyEmail('');
      setNewKeyNotes('');
      setActionMsg(`Generated license key ${created.code}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate license key.');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1520] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Subscription &amp; Offline Licensing Admin
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Signed in as administrator{' '}
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                {adminUser.email}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setEditTarget({
                uid: '',
                email: '',
                displayName: '',
                plan: 'pro_monthly',
                status: 'active',
                offlineEnabled: true,
                maxRigs: 1,
                maxDevices: getDefaultMaxDevicesForPlan('pro_monthly'),
                registeredDevices: [],
                expiresDate: addDaysToIsoDate(30),
                licenseKey: 'ADMIN-DIRECT',
                notes: '',
                isNewUid: true,
              })
            }
            disabled={!isOnline}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-amber-500" />
            Assign by UID
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={!isOnline || loading}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-amber-500 px-3 py-1.5 text-xs font-bold text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Registered Users', value: kpis.totalUsers, tone: 'text-slate-900 dark:text-slate-100' },
          { label: 'Active Paid (Offline)', value: kpis.activePaid, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Active Trials', value: kpis.trials, tone: 'text-sky-600 dark:text-sky-400' },
          { label: 'Suspended / Expired', value: kpis.blockedOrExpired, tone: 'text-rose-600 dark:text-rose-400' },
          { label: 'Unused License Keys', value: kpis.unusedKeys, tone: 'text-amber-600 dark:text-amber-400' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1520] px-4 py-3"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {kpi.label}
            </div>
            <div className={`mt-1 text-xl font-bold font-mono tabular-nums ${kpi.tone}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-500 dark:text-rose-300 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {actionMsg && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{actionMsg}</span>
          <button
            type="button"
            onClick={() => setActionMsg(null)}
            className="font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setSubTab('users')}
          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'users'
              ? 'border-amber-500 text-slate-950 dark:text-amber-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Users &amp; Subscriptions ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('licenses')}
          className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
            subTab === 'licenses'
              ? 'border-amber-500 text-slate-950 dark:text-amber-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          License Keys ({licenses.length})
        </button>
      </div>

      {/* USERS & SUBSCRIPTIONS TAB */}
      {subTab === 'users' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1520] overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search email, name, UID, or license key..."
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'paid', label: 'Paid Active' },
                  { id: 'trial', label: 'Trial' },
                  { id: 'free', label: 'Free' },
                  { id: 'blocked', label: 'Suspended / Expired' },
                ] as { id: UserFilterMode; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`rounded-md px-2.5 py-1 border transition-colors cursor-pointer whitespace-nowrap ${
                    userFilter === f.id
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Supervisor / Account</th>
                  <th className="px-4 py-2.5 font-semibold">Plan</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Offline App</th>
                  <th className="px-4 py-2.5 font-semibold">Devices</th>
                  <th className="px-4 py-2.5 font-semibold">Expires</th>
                  <th className="px-4 py-2.5 font-semibold">License Key</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      Loading user directory from Firestore...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      No matching users found.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((entry) => {
                    const sub = entry.subscription;
                    const isSelfAdmin = isAdminEmail(entry.email);
                    const expired = sub ? isSubscriptionExpired(sub.expiresAt) : false;
                    const offlineUnlocked =
                      isSelfAdmin ||
                      (Boolean(sub) &&
                        sub!.plan !== 'free' &&
                        sub!.offlineEnabled &&
                        (sub!.status === 'active' || sub!.status === 'trial') &&
                        !expired);

                    return (
                      <tr
                        key={entry.uid}
                        className="hover:bg-slate-50 dark:hover:bg-slate-900/40"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            {entry.displayName}
                            {isSelfAdmin && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                                ADMIN
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.email || 'No email'}
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            {entry.uid}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-medium">
                          {isSelfAdmin
                            ? 'Admin Unlimited'
                            : getPlanLabel(sub?.plan || 'free')}
                        </td>
                        <td className="px-4 py-3">
                          {isSelfAdmin ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              Active
                            </span>
                          ) : expired ? (
                            <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                              Expired
                            </span>
                          ) : sub?.status === 'active' ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              Active
                            </span>
                          ) : sub?.status === 'trial' ? (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                              Trial
                            </span>
                          ) : sub?.status === 'suspended' ? (
                            <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                              Suspended
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-slate-200 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                              Free
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {offlineUnlocked ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                              <Unlock className="w-3.5 h-3.5" />
                              Allowed
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-slate-400">
                              <Lock className="w-3.5 h-3.5" />
                              Locked
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                          {isSelfAdmin
                            ? 'Unlimited'
                            : `${sub?.registeredDevices.length || 0} / ${sub ? getEffectiveMaxDevices(sub, null) : 0}`}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                          {isSelfAdmin
                            ? 'Never'
                            : sub?.expiresAt
                              ? formatShortDate(sub.expiresAt.slice(0, 10))
                              : sub && sub.plan !== 'free'
                                ? 'Lifetime'
                                : '—'}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {sub?.licenseKey || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {!isSelfAdmin && (
                            <div className="inline-flex items-center gap-1.5">
                              {!offlineUnlocked ? (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickGrantOrRevoke(entry, true)}
                                  className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
                                >
                                  +30d Pro
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickGrantOrRevoke(entry, false)}
                                  className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer whitespace-nowrap"
                                >
                                  Suspend
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(entry)}
                                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                Manage
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* LICENSE KEYS TAB */}
      {subTab === 'licenses' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => void handleCreateKey(e)}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1520] p-4 grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-7 gap-3 items-end text-xs"
          >
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Plan Tier
              </label>
              <select
                value={newKeyPlan}
                onChange={(e) => {
                  const next = e.target.value as Exclude<SubscriptionPlan, 'free'>;
                  setNewKeyPlan(next);
                  if (next === 'pro_monthly') setNewKeyDays(30);
                  else if (next === 'pro_annual') setNewKeyDays(365);
                  setNewKeyMaxDevices(getDefaultMaxDevicesForPlan(next));
                }}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              >
                <option value="pro_monthly">Pro Monthly</option>
                <option value="pro_annual">Pro Annual</option>
                <option value="rig_enterprise">Rig Enterprise</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Duration (Days, 0 = Lifetime)
              </label>
              <input
                type="number"
                min={0}
                max={3650}
                value={newKeyDays}
                onChange={(e) => setNewKeyDays(Number(e.target.value) || 0)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Max Rigs
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={newKeyMaxRigs}
                onChange={(e) => setNewKeyMaxRigs(Number(e.target.value) || 1)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Max Devices
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={newKeyMaxDevices}
                onChange={(e) => setNewKeyMaxDevices(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Lock to Gmail (Optional)
              </label>
              <input
                type="email"
                value={newKeyEmail}
                onChange={(e) => setNewKeyEmail(e.target.value)}
                placeholder="Any verified user"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Notes
              </label>
              <input
                type="text"
                value={newKeyNotes}
                onChange={(e) => setNewKeyNotes(e.target.value)}
                placeholder="Client / Rig name"
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={!isOnline || creatingKey}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {creatingKey ? 'Generating...' : 'Generate Key'}
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1520] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">License Key</th>
                    <th className="px-4 py-2.5 font-semibold">Plan &amp; Validity</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Issued / Redeemed By</th>
                    <th className="px-4 py-2.5 font-semibold">Notes</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {licenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No license keys generated yet.
                      </td>
                    </tr>
                  ) : (
                    licenses.map((lic) => (
                      <tr
                        key={lic.code}
                        className="hover:bg-slate-50 dark:hover:bg-slate-900/40"
                      >
                        <td className="px-4 py-3">
                          <div className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900 dark:text-slate-100">
                            <span>{lic.code}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(lic.code)}
                              className="p-1 text-slate-400 hover:text-amber-500 cursor-pointer"
                              title="Copy License Key"
                            >
                              {copiedCode === lic.code ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">{getPlanLabel(lic.plan)}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {lic.durationDays === 0 ? 'Lifetime' : `${lic.durationDays} days`} ·{' '}
                            {lic.maxRigs} rig(s) · {lic.maxDevices} device(s)
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {lic.status === 'unused' ? (
                            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                              Unused
                            </span>
                          ) : lic.status === 'redeemed' ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="w-3 h-3" />
                              Redeemed
                            </span>
                          ) : (
                            <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                              Revoked
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11px]">
                          {lic.status === 'redeemed' ? (
                            <div>
                              <div className="font-medium text-slate-800 dark:text-slate-200">
                                {lic.redeemedByEmail}
                              </div>
                              {lic.redeemedAt && (
                                <div className="font-mono text-slate-400">
                                  {formatShortDate(lic.redeemedAt.slice(0, 10))}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">
                              {lic.issuedToEmail || 'Open (any verified Gmail)'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-500 dark:text-slate-400 max-w-[200px] truncate">
                          {lic.notes || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {lic.status === 'unused' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminRevokeLicenseKey(lic.code);
                                  await loadAll();
                                }}
                                className="inline-flex items-center gap-1 rounded border border-amber-500/40 px-2 py-1 text-[11px] font-semibold text-amber-600 dark:text-amber-300 hover:bg-amber-500/10 cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                Revoke
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await adminDeleteLicenseKey(lic.code);
                                await loadAll();
                              }}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* EDIT / ASSIGN USER SUBSCRIPTION MODAL */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1520] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 shrink-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editTarget.isNewUid
                  ? 'Assign Subscription by User UID'
                  : 'Manage User Subscription'}
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveUserSubscription(e)}
              className="p-5 space-y-3.5 text-xs overflow-y-auto"
            >
              {editTarget.isNewUid ? (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Firebase User UID
                    </label>
                    <input
                      type="text"
                      required
                      value={editTarget.uid}
                      onChange={(e) =>
                        setEditTarget({ ...editTarget, uid: e.target.value })
                      }
                      placeholder="Paste user UID"
                      className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        value={editTarget.email}
                        onChange={(e) =>
                          setEditTarget({ ...editTarget, email: e.target.value })
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Display Name
                      </label>
                      <input
                        type="text"
                        value={editTarget.displayName}
                        onChange={(e) =>
                          setEditTarget({ ...editTarget, displayName: e.target.value })
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {editTarget.displayName}
                  </div>
                  <div className="text-[11px] text-slate-500">{editTarget.email}</div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Subscription Plan
                  </label>
                  <select
                    value={editTarget.plan}
                    onChange={(e) => {
                      const nextPlan = e.target.value as SubscriptionPlan;
                      setEditTarget({
                        ...editTarget,
                        plan: nextPlan,
                        offlineEnabled: nextPlan !== 'free',
                        status: nextPlan === 'free' ? 'inactive' : 'active',
                        maxDevices: getDefaultMaxDevicesForPlan(nextPlan),
                      });
                    }}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  >
                    <option value="free">Free (Online Only)</option>
                    <option value="pro_monthly">Pro Monthly (1 device)</option>
                    <option value="pro_annual">Pro Annual (2 devices)</option>
                    <option value="rig_enterprise">Rig Enterprise (5 devices)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Status
                  </label>
                  <select
                    value={editTarget.status}
                    onChange={(e) => {
                      const nextStatus = e.target.value as SubscriptionStatus;
                      setEditTarget({
                        ...editTarget,
                        status: nextStatus,
                        offlineEnabled:
                          nextStatus === 'active' || nextStatus === 'trial'
                            ? editTarget.plan !== 'free'
                            : false,
                      });
                    }}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                  >
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="expired">Expired</option>
                    <option value="suspended">Suspended</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editTarget.offlineEnabled}
                  onChange={(e) =>
                    setEditTarget({ ...editTarget, offlineEnabled: e.target.checked })
                  }
                  className="rounded border-slate-400 text-amber-500 focus:ring-amber-500"
                />
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    Allow Offline App Download &amp; Install
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Uncheck to lock offline caching &amp; PWA installation for this user.
                  </div>
                </div>
              </label>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Max Rigs
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={editTarget.maxRigs}
                    onChange={(e) =>
                      setEditTarget({
                        ...editTarget,
                        maxRigs: Number(e.target.value) || 1,
                      })
                    }
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Max Devices
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={editTarget.maxDevices}
                    onChange={(e) =>
                      setEditTarget({
                        ...editTarget,
                        maxDevices: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    value={editTarget.expiresDate}
                    onChange={(e) =>
                      setEditTarget({ ...editTarget, expiresDate: e.target.value })
                    }
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {[
                  { label: '+30 Days', days: 30 },
                  { label: '+90 Days', days: 90 },
                  { label: '+1 Year', days: 365 },
                  { label: 'No Expiry', days: null },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setEditTarget({
                        ...editTarget,
                        expiresDate:
                          preset.days === null ? '' : addDaysToIsoDate(preset.days),
                      })
                    }
                    className="rounded border border-slate-300 dark:border-slate-700 px-2 py-0.5 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {!editTarget.isNewUid && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                      <Laptop className="w-3.5 h-3.5 text-amber-500" />
                      Registered Offline Devices
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {editTarget.registeredDevices.length} / {editTarget.maxDevices}
                    </span>
                  </div>
                  {editTarget.registeredDevices.length === 0 ? (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      No devices registered by this user yet.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {editTarget.registeredDevices.map((dev) => (
                        <div
                          key={dev.id}
                          className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111A] px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {dev.label}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {dev.platform} ·{' '}
                              {dev.registeredAt ? formatShortDate(dev.registeredAt.slice(0, 10)) : '—'}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!isOnline || removingDeviceId === dev.id}
                            onClick={() => void handleRevokeUserDevice(dev.id, dev.label)}
                            className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2 py-0.5 text-[10px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-40 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                            {removingDeviceId === dev.id ? 'Revoking...' : 'Revoke'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Admin Notes / Reference
                </label>
                <input
                  type="text"
                  value={editTarget.notes}
                  onChange={(e) =>
                    setEditTarget({ ...editTarget, notes: e.target.value })
                  }
                  placeholder="PO number, contract ref, or remarks"
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="rounded-md border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingUser}
                  className="rounded-md bg-amber-500 px-4 py-1.5 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                >
                  {savingUser ? 'Saving...' : 'Save Licensing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
