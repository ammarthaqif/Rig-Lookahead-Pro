import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import firebaseConfig from '../firebase-applet-config.json';
import { buildCleanCampaignState, buildSeedCampaignState } from './data/seedCampaign';
import {
  createSnapshotFromState,
  recalculateDsvSequence,
  splitSequentialActivity,
} from './engine/lookaheadEngine';
import {
  clearSyncedOrAllQueue,
  clearSyncLogs,
  enqueueSyncMutation,
  loadCampaignState,
  loadSyncLogs,
  loadSyncQueue,
  saveCampaignState,
} from './storage/offlineDb';
import {
  createFirebaseSyncAdapter,
  defaultCloudSyncAdapter,
  runBackgroundSync,
} from './storage/syncEngine';
import {
  ensureUserProfileDoc,
  loadUserCampaignFromCloud,
  publishOrUpdateSharedLookahead,
  revokeSharedLookahead,
  saveUserCampaignToCloud,
  subscribeToOwnSubscription,
} from './storage/firebaseSync';
import {
  canUseOfflineOnThisDevice,
  clearEntitlementCache,
  FREE_DSV_ACTIVITY_LIMIT,
  getEffectiveMaxDevices,
  getOrCreateLocalDeviceInfo,
  hasActiveOfflineSubscription,
  isAdminUser,
  isCurrentDeviceRegistered,
  loadVerifiedEntitlementCache,
  LocalDeviceInfo,
  saveLocalDeviceLabel,
  saveVerifiedEntitlementCache,
  syncOfflineServiceWorker,
} from './storage/offlineEntitlement';
import {
  CampaignState,
  Contractor,
  DailyVesselPlacement,
  DrillingActivity,
  EquipmentItem,
  EquipmentPackageTransfer,
  EquipmentWhereabouts,
  LoadoutReadinessStatus,
  LookaheadHorizon,
  PobMovement,
  ProjectDetails,
  RigDetails,
  SyncLogEntry,
  SyncQueueItem,
  UserSubscription,
  Vessel,
  VesselMovement,
  VesselMovementStatus,
  WeatherRating,
} from './types/operations';
import {
  addDaysISO,
  formatShortDate,
  formatTimestampTime,
  todayISO,
} from './utils/dateUtils';
import { LookaheadBoardView } from './components/LookaheadBoardView';
import { DsvInputSheetView } from './components/DsvInputSheetView';
import { LogisticsAndLoadoutView } from './components/LogisticsAndLoadoutView';
import { CampaignSetupModal } from './components/CampaignSetupModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ShareBoardModal } from './components/ShareBoardModal';
import { SharedBoardViewer } from './components/SharedBoardViewer';
import { SubscriptionModal } from './components/SubscriptionModal';
import { AdminDashboardView } from './components/AdminDashboardView';
import { UserGuideView } from './components/UserGuideView';

type MainTab = 'board' | 'dsv' | 'logistics' | 'guide' | 'admin';

function getShareCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('s') || params.get('share');
  return code && code.trim().length > 0 ? code.trim() : null;
}

function isDummySeedCampaign(s: CampaignState): boolean {
  const isCurrentDummy =
    s.rig.wellId === 'Demo Well X-01' &&
    s.rig.rigName === 'Rig Alpha-01' &&
    s.rig.operatorName === 'Sample Operator Corp';
  const isPrevDummy =
    s.rig.wellId === 'Kestrel-B 204' &&
    s.rig.rigName === 'Rig Vanguard IV' &&
    s.rig.operatorName === 'Apex Offshore Energy';
  return isCurrentDummy || isPrevDummy;
}

export default function App() {
  const shareCodeFromUrl = getShareCodeFromUrl();
  if (shareCodeFromUrl) {
    return <SharedBoardViewer shortCode={shareCodeFromUrl} />;
  }
  return <DsvWorkspaceApp />;
}

function DsvWorkspaceApp() {
  const [state, setState] = useState<CampaignState | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('board');
  const [highlightedActivityId, setHighlightedActivityId] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<LookaheadHorizon>(14);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);

  // Firebase Auth, Licensing & Live Share State
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false);
  const [activeShareCode, setActiveShareCode] = useState<string | null>(null);
  const [isPublishingShare, setIsPublishingShare] = useState(false);
  const [pendingCloudMerge, setPendingCloudMerge] = useState<{
    cloudState: CampaignState;
    cloudShareCode: string | null;
  } | null>(null);

  // Low-glare control room dark mode by default
  const [isDark, setIsDark] = useState(true);

  // Connectivity & Offline Sync state
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const syncInFlightRef = useRef(false);
  const syncBackoffUntilRef = useRef(0);

  const effectiveOnline = browserOnline;

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDark]);

  const [localDevice, setLocalDevice] = useState<LocalDeviceInfo>(() =>
    getOrCreateLocalDeviceInfo()
  );
  const isAdmin = isAdminUser(user);
  const hasPaidSubscription = hasActiveOfflineSubscription(subscription, user);
  const isDeviceRegistered = isCurrentDeviceRegistered(
    subscription,
    user,
    localDevice.id
  );
  const canInstallOffline = canUseOfflineOnThisDevice(
    subscription,
    user,
    localDevice.id
  );
  const maxDevices = getEffectiveMaxDevices(subscription, user);
  const registeredDeviceCount = subscription?.registeredDevices?.length || 0;

  // Listen to Firebase Auth state changes & hydrate cached offline entitlement
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setSubscription(loadVerifiedEntitlementCache(firebaseUser.uid));
      } else {
        setSubscription(null);
        setActiveTab((curr) => (curr === 'admin' ? 'board' : curr));
      }
    });
    return () => unsub();
  }, []);

  // Live subscription listener from Firestore when online
  useEffect(() => {
    if (!authReady || !user || !effectiveOnline) return;
    const unsub = subscribeToOwnSubscription(
      user.uid,
      (sub) => {
        setSubscription(sub);
        saveVerifiedEntitlementCache(user, sub);
      },
      () => {
        // Keep cached entitlement if transient connection issue
      }
    );
    return () => unsub();
  }, [authReady, user, effectiveOnline]);

  // Gate Service Worker & offline caching strictly on active paid subscription (or admin)
  useEffect(() => {
    if (!authReady) return;
    void syncOfflineServiceWorker(canInstallOffline);
  }, [authReady, canInstallOffline]);

  // Initial load from IndexedDB + automatic v2 migration + midnight auto-advance
  useEffect(() => {
    let mounted = true;
    (async () => {
      let loaded = await loadCampaignState();
      if (!loaded || loaded.version !== 2) {
        loaded = buildCleanCampaignState();
        await saveCampaignState(loaded);
      }

      const realToday = todayISO();
      if (
        loaded.project.autoAdvanceMidnight &&
        loaded.project.lastAutoAdvanceCheckDate < realToday &&
        loaded.project.asOfDate < loaded.project.campaignEndDate
      ) {
        const snapshot = createSnapshotFromState(loaded);
        const clampedNext =
          realToday <= loaded.project.campaignEndDate
            ? realToday
            : loaded.project.campaignEndDate;
        loaded = {
          ...loaded,
          project: {
            ...loaded.project,
            asOfDate: clampedNext,
            lastAutoAdvanceCheckDate: realToday,
          },
          snapshots: [...loaded.snapshots, snapshot],
          updatedAt: new Date().toISOString(),
        };
        await saveCampaignState(loaded);
      }

      try {
        const purgeFlagKey = 'riglookahead_logs_sanitized_v3';
        if (typeof window !== 'undefined' && !window.localStorage.getItem(purgeFlagKey)) {
          await clearSyncLogs();
          window.localStorage.setItem(purgeFlagKey, '1');
        }
      } catch {
        // Ignore storage errors
      }

      const [q, logs] = await Promise.all([loadSyncQueue(), loadSyncLogs()]);
      if (!mounted) return;
      setState(loaded);
      setHorizon(loaded.project.defaultHorizon);
      setSyncQueue(q);
      setSyncLogs(logs);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Cloud hydration whenever signed-in user changes & we are online
  useEffect(() => {
    if (!authReady || !user || !effectiveOnline || !state) return;
    let cancelled = false;

    (async () => {
      try {
        await ensureUserProfileDoc(user);
        const { campaign, activeShareCode: cloudCode } = await loadUserCampaignFromCloud(
          user.uid
        );
        if (cancelled) return;
        setActiveShareCode(cloudCode);

        if (!campaign) {
          // Brand-new user account: ensure it starts with a clean database and clears any dummy data
          const looksDummy = isDummySeedCampaign(state);
          const hasRealLocalData =
            !looksDummy &&
            (state.activities.length > 0 ||
              state.pobMovements.length > 0 ||
              state.equipmentTransfers.length > 0 ||
              state.dailyVesselPlacements.length > 0);
          const initialUserState = hasRealLocalData ? state : buildCleanCampaignState();

          const { syncedAt } = await saveUserCampaignToCloud(user, initialUserState, null);
          if (!cancelled) {
            const next = { ...initialUserState, lastSyncedAt: syncedAt };
            setState(next);
            setHorizon(next.project.defaultHorizon);
            await saveCampaignState(next);
            await clearSyncedOrAllQueue();
            setSyncQueue([]);
          }
        } else {
          const localHasPending = syncQueue.some((q) => q.status === 'pending');
          const localNeverSynced = !state.lastSyncedAt;
          if (localNeverSynced && !localHasPending) {
            // Fresh local seed -> seamlessly adopt user's saved cloud campaign
            setState(campaign);
            setHorizon(campaign.project.defaultHorizon);
            await saveCampaignState(campaign);
          } else if (campaign.updatedAt > state.updatedAt) {
            if (!localHasPending) {
              setState(campaign);
              setHorizon(campaign.project.defaultHorizon);
              await saveCampaignState(campaign);
            } else {
              setPendingCloudMerge({
                cloudState: campaign,
                cloudShareCode: cloudCode,
              });
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Cloud hydration error:', err);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // Only trigger when user signs in or comes online once state is loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid, effectiveOnline, Boolean(state)]);

  // Periodic midnight rollover check
  useEffect(() => {
    const timer = setInterval(() => {
      setState((prev) => {
        if (!prev || !prev.project.autoAdvanceMidnight) return prev;
        const realToday = todayISO();
        if (
          prev.project.lastAutoAdvanceCheckDate < realToday &&
          prev.project.asOfDate < prev.project.campaignEndDate
        ) {
          const snapshot = createSnapshotFromState(prev);
          const nextAsOf =
            realToday <= prev.project.campaignEndDate
              ? realToday
              : prev.project.campaignEndDate;
          const updated: CampaignState = {
            ...prev,
            project: {
              ...prev.project,
              asOfDate: nextAsOf,
              lastAutoAdvanceCheckDate: realToday,
            },
            snapshots: [...prev.snapshots, snapshot],
            updatedAt: new Date().toISOString(),
          };
          void saveCampaignState(updated);
          return updated;
        }
        return prev;
      });
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const triggerSync = useCallback(
    async (currentState?: CampaignState, manual = false) => {
      const target = currentState || state;
      if (!target || !effectiveOnline || syncInFlightRef.current) return;
      if (!manual && Date.now() < syncBackoffUntilRef.current) return;

      syncInFlightRef.current = true;
      setIsSyncing(true);
      try {
        const adapter = user
          ? createFirebaseSyncAdapter(user, activeShareCode)
          : defaultCloudSyncAdapter;
        const result = await runBackgroundSync(
          target,
          effectiveOnline,
          adapter,
          Boolean(user)
        );
        if (result.synced && result.syncedAt) {
          setState((prev) =>
            prev ? { ...prev, lastSyncedAt: result.syncedAt } : prev
          );
        }
        if (user && activeShareCode) {
          await publishOrUpdateSharedLookahead(user, target, horizon, activeShareCode);
        }
        syncBackoffUntilRef.current = 0;
        setSyncQueue(result.remainingQueue);
        setSyncLogs(result.logs);
      } catch (err) {
        // Back off 15s on transient cloud unavailability; edits stay safely persisted in IndexedDB
        syncBackoffUntilRef.current = Date.now() + 15000;
        console.warn('Cloud sync deferred (queued locally in IndexedDB):', err);
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [state, effectiveOnline, user, activeShareCode, horizon]
  );

  useEffect(() => {
    const handleOnline = () => {
      syncBackoffUntilRef.current = 0;
      setBrowserOnline(true);
    };
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (
      effectiveOnline &&
      state &&
      syncQueue.some((q) => q.status === 'pending') &&
      Date.now() >= syncBackoffUntilRef.current
    ) {
      void triggerSync(state, false);
    }
  }, [effectiveOnline, state, syncQueue, triggerSync]);

  const commitMutation = useCallback(
    async (nextState: CampaignState, actionType: string, summary: string) => {
      const stamped: CampaignState = {
        ...nextState,
        updatedAt: new Date().toISOString(),
      };
      setState(stamped);
      await saveCampaignState(stamped);

      const queueItem: SyncQueueItem = {
        id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        actionType,
        summary,
        status: 'pending',
      };
      await enqueueSyncMutation(queueItem);
      const updatedQueue = await loadSyncQueue();
      setSyncQueue(updatedQueue);

      if (effectiveOnline && !syncInFlightRef.current) {
        syncInFlightRef.current = true;
        setIsSyncing(true);
        try {
          const adapter = user
            ? createFirebaseSyncAdapter(user, activeShareCode)
            : defaultCloudSyncAdapter;
          const result = await runBackgroundSync(stamped, true, adapter, Boolean(user));
          if (result.synced && result.syncedAt) {
            setState((curr) =>
              curr ? { ...curr, lastSyncedAt: result.syncedAt } : curr
            );
          }
          if (user && activeShareCode) {
            await publishOrUpdateSharedLookahead(
              user,
              stamped,
              stamped.project.defaultHorizon,
              activeShareCode
            );
          }
          syncBackoffUntilRef.current = 0;
          setSyncQueue(result.remainingQueue);
          setSyncLogs(result.logs);
        } catch (err) {
          syncBackoffUntilRef.current = Date.now() + 15000;
          console.warn('Cloud push deferred (queued locally in IndexedDB):', err);
        } finally {
          syncInFlightRef.current = false;
          setIsSyncing(false);
        }
      }
    },
    [effectiveOnline, user, activeShareCode]
  );

  const handleSignInGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const msg = err instanceof Error ? err.message : String(err);

      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        const host =
          typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(`UNAUTHORIZED_DOMAIN:${host}`);
        return;
      }
      if (code === 'auth/popup-blocked' || msg.includes('auth/popup-blocked')) {
        setAuthError(
          'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.'
        );
        return;
      }
      setAuthError(msg);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    const prevUid = user?.uid;
    try {
      await signOut(auth);
    } catch (err) {
      console.warn('Firebase signOut notice:', err);
    }
    clearEntitlementCache(prevUid);
    setSubscription(null);
    setActiveTab((curr) => (curr === 'admin' ? 'board' : curr));
    setActiveShareCode(null);
    setPendingCloudMerge(null);
    const clean = buildCleanCampaignState();
    setState(clean);
    setHorizon(clean.project.defaultHorizon);
    await saveCampaignState(clean);
    await clearSyncedOrAllQueue();
    await clearSyncLogs();
    setSyncQueue([]);
    setSyncLogs([]);
  };

  const handlePublishOrRefreshShare = async (): Promise<string | null> => {
    if (!user || !state || !effectiveOnline) return null;
    setIsPublishingShare(true);
    try {
      const code = await publishOrUpdateSharedLookahead(
        user,
        state,
        horizon,
        activeShareCode
      );
      setActiveShareCode(code);
      return code;
    } finally {
      setIsPublishingShare(false);
    }
  };

  const handleRevokeShare = async () => {
    if (!user || !state || !activeShareCode) return;
    setIsPublishingShare(true);
    try {
      await revokeSharedLookahead(user, state, activeShareCode);
      setActiveShareCode(null);
    } finally {
      setIsPublishingShare(false);
    }
  };

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B111A] text-slate-200 text-sm font-mono">
        Loading RigLookahead Pro Offline Store...
      </div>
    );
  }

  const stepAsOfDate = (deltaDays: number) => {
    const targetDate = addDaysISO(state.project.asOfDate, deltaDays);
    if (
      targetDate < state.project.campaignStartDate ||
      targetDate > state.project.campaignEndDate
    ) {
      return;
    }
    void commitMutation(
      { ...state, project: { ...state.project, asOfDate: targetDate } },
      'AS_OF_STEP',
      `Stepped operational date to ${targetDate}`
    );
  };

  const setAsOfDateDirect = (newDate: string) => {
    if (!newDate) return;
    void commitMutation(
      { ...state, project: { ...state.project, asOfDate: newDate } },
      'AS_OF_SET',
      `Set operational date to ${newDate}`
    );
  };

  const handleHorizonChange = (h: LookaheadHorizon) => {
    setHorizon(h);
    void commitMutation(
      { ...state, project: { ...state.project, defaultHorizon: h } },
      'HORIZON_CHANGE',
      `Switched lookahead horizon to ${h}-Day`
    );
  };

  // DSV Input Sheet Handlers (automatically recalculate sequential Start Times across days)
  const handleReplaceAllActivities = (activities: DrillingActivity[], summary: string) => {
    if (
      !hasPaidSubscription &&
      activities.length > FREE_DSV_ACTIVITY_LIMIT &&
      activities.length > state.activities.length
    ) {
      setShowSubscriptionModal(true);
      return;
    }
    const recalculated = recalculateDsvSequence(activities);
    void commitMutation({ ...state, activities: recalculated }, 'DSV_SEQUENCE_UPDATE', summary);
  };

  const handleSplitActivity = (id: string, firstPartMinutes: number) => {
    if (!canInstallOffline && state.activities.length >= FREE_DSV_ACTIVITY_LIMIT) {
      setShowSubscriptionModal(true);
      return;
    }
    const recalculated = splitSequentialActivity(
      state.activities,
      id,
      firstPartMinutes,
      state.project.campaignEndDate
    );
    void commitMutation(
      { ...state, activities: recalculated },
      'ACTIVITY_SPLIT',
      `Split operation row into 2 sequential rows`
    );
  };

  const handleRecalculateSequence = () => {
    const recalculated = recalculateDsvSequence(state.activities);
    void commitMutation(
      { ...state, activities: recalculated },
      'SCHEDULE_CASCADE',
      `Recalculated sequential Start Times across campaign`
    );
  };

  const handleImportDsvActivities = (
    imported: DrillingActivity[],
    mode: 'append' | 'replace'
  ) => {
    const base =
      mode === 'replace'
        ? []
        : [...state.activities].sort((a, b) => a.orderIndex - b.orderIndex);

    let effectiveImported = imported;
    if (!canInstallOffline) {
      const remainingSlots =
        mode === 'replace'
          ? FREE_DSV_ACTIVITY_LIMIT
          : Math.max(0, FREE_DSV_ACTIVITY_LIMIT - base.length);
      if (remainingSlots === 0) {
        setShowSubscriptionModal(true);
        return;
      }
      effectiveImported = imported.slice(0, remainingSlots);
    }

    const merged = [...base, ...effectiveImported].map((a, idx) => ({ ...a, orderIndex: idx }));
    const recalculated = recalculateDsvSequence(merged);
    void commitMutation(
      { ...state, activities: recalculated },
      'DSV_EXCEL_CLIPBOARD_IMPORT',
      `Imported ${effectiveImported.length} DSV operations (${mode})`
    );
  };

  const handleClearAllData = async () => {
    const clean = buildCleanCampaignState();
    setHorizon(clean.project.defaultHorizon);
    await clearSyncedOrAllQueue();
    await clearSyncLogs();
    setSyncQueue([]);
    setSyncLogs([]);
    void commitMutation(clean, 'CAMPAIGN_CLEAR', 'Cleared all data to clean database');
  };

  const handleClearSyncLogsOnly = async () => {
    await clearSyncLogs();
    setSyncLogs([]);
  };

  const handlePopulateSampleData = () => {
    const sample = buildSeedCampaignState();
    setHorizon(sample.project.defaultHorizon);
    void commitMutation(
      sample,
      'CAMPAIGN_POPULATE_SAMPLE',
      'Populated sample Demo Well X-01 / Rig Alpha-01 campaign'
    );
  };

  // Lookahead Board Weather & Direct Cell Handlers
  const handleUpdateWeather = (date: string, rating: WeatherRating) => {
    const exists = state.dailyWeather.some((w) => w.date === date);
    const nextWeather = exists
      ? state.dailyWeather.map((w) => (w.date === date ? { ...w, rating } : w))
      : [...state.dailyWeather, { date, rating }];
    void commitMutation(
      { ...state, dailyWeather: nextWeather },
      'WEATHER_UPDATE',
      `Updated weather for ${date} to ${rating}`
    );
  };

  const handleReplaceEquipmentDay = (
    date: string,
    direction: 'TO_RIG' | 'FROM_RIG',
    items: EquipmentPackageTransfer[]
  ) => {
    const kept = state.equipmentTransfers.filter(
      (t) => !(t.date === date && t.direction === direction)
    );
    void commitMutation(
      { ...state, equipmentTransfers: [...kept, ...items] },
      'BOARD_EQUIP_EDIT',
      `Updated ${direction === 'TO_RIG' ? 'Equipment To Rig' : 'Equipment From Rig'} for ${date}`
    );
  };

  const handleReplaceVesselsDay = (date: string, items: DailyVesselPlacement[]) => {
    const kept = state.dailyVesselPlacements.filter((v) => v.date !== date);
    void commitMutation(
      { ...state, dailyVesselPlacements: [...kept, ...items] },
      'BOARD_VESSELS_EDIT',
      `Updated vessel placements for ${date}`
    );
  };

  const handleReplaceCrewDay = (date: string, items: PobMovement[]) => {
    const kept = state.pobMovements.filter((p) => p.date !== date);
    void commitMutation(
      { ...state, pobMovements: [...kept, ...items] },
      'BOARD_CREW_EDIT',
      `Updated crew change & POB for ${date}`
    );
  };

  const handleUpsertVesselPlacement = (placement: DailyVesselPlacement) => {
    void commitMutation(
      {
        ...state,
        dailyVesselPlacements: [...state.dailyVesselPlacements, placement],
      },
      'VESSEL_PLACEMENT_ADD',
      `Added vessel placement "${placement.statusText}" on ${placement.date}`
    );
  };

  const handleDeleteVesselPlacement = (id: string) => {
    void commitMutation(
      {
        ...state,
        dailyVesselPlacements: state.dailyVesselPlacements.filter((v) => v.id !== id),
      },
      'VESSEL_PLACEMENT_DEL',
      `Removed vessel placement`
    );
  };

  const handleAddEquipmentTransfer = (transfer: Omit<EquipmentPackageTransfer, 'id'>) => {
    const entry: EquipmentPackageTransfer = {
      ...transfer,
      id: `eqt-${Date.now().toString(36)}`,
    };
    void commitMutation(
      { ...state, equipmentTransfers: [...state.equipmentTransfers, entry] },
      'EQUIP_TRANSFER_ADD',
      `Added ${transfer.direction} package on ${transfer.date}`
    );
  };

  const handleDeleteEquipmentTransfer = (id: string) => {
    void commitMutation(
      {
        ...state,
        equipmentTransfers: state.equipmentTransfers.filter((t) => t.id !== id),
      },
      'EQUIP_TRANSFER_DEL',
      `Deleted equipment transfer package`
    );
  };

  const handleBulkImportBoardLogistics = (
    weatherUpdates: { date: string; rating: WeatherRating }[],
    vesselPlacements: DailyVesselPlacement[],
    mode: 'append' | 'replace-dates'
  ) => {
    const weatherMap = new Map(state.dailyWeather.map((w) => [w.date, w]));
    weatherUpdates.forEach((wu) => {
      weatherMap.set(wu.date, { date: wu.date, rating: wu.rating });
    });

    const importedDates = new Set(vesselPlacements.map((v) => v.date));
    const basePlacements =
      mode === 'replace-dates'
        ? state.dailyVesselPlacements.filter((v) => !importedDates.has(v.date))
        : state.dailyVesselPlacements;

    void commitMutation(
      {
        ...state,
        dailyWeather: Array.from(weatherMap.values()),
        dailyVesselPlacements: [...basePlacements, ...vesselPlacements],
      },
      'LOGISTICS_BULK_IMPORT',
      `Imported ${vesselPlacements.length} vessel placements and ${weatherUpdates.length} weather ratings`
    );
  };

  // Excel Crew Import Handler
  const handleImportCrewMovements = (
    entries: PobMovement[],
    mode: 'append' | 'replace-dates'
  ) => {
    const importedDates = new Set(entries.map((e) => e.date));
    const baseMovements =
      mode === 'replace-dates'
        ? state.pobMovements.filter((p) => !importedDates.has(p.date))
        : state.pobMovements;
    void commitMutation(
      { ...state, pobMovements: [...baseMovements, ...entries] },
      'EXCEL_CREW_IMPORT',
      `Imported ${entries.length} crew movement rows from Radio Operator Excel`
    );
  };

  // Excel Equipment Import Handler
  const handleImportEquipmentTransfers = (
    transfers: EquipmentPackageTransfer[],
    catalogAdditions: EquipmentItem[],
    mode: 'append' | 'replace-dates'
  ) => {
    const importedDates = new Set(transfers.map((t) => t.date));
    const baseTransfers =
      mode === 'replace-dates'
        ? state.equipmentTransfers.filter((t) => !importedDates.has(t.date))
        : state.equipmentTransfers;

    const existingNames = new Set(state.equipment.map((e) => e.name.toLowerCase()));
    const freshCatalog = catalogAdditions.filter(
      (c) => !existingNames.has(c.name.toLowerCase())
    );

    void commitMutation(
      {
        ...state,
        equipmentTransfers: [...baseTransfers, ...transfers],
        equipment: [...state.equipment, ...freshCatalog],
      },
      'EXCEL_EQUIP_IMPORT',
      `Imported ${transfers.length} contractor equipment packages from Excel`
    );
  };

  // Equipment Call-Out & Whereabouts Handlers
  const handleUpdateCalloutReadiness = (
    activityId: string,
    requirementId: string,
    status: LoadoutReadinessStatus,
    targetVesselId?: string
  ) => {
    let linkedEqId: string | undefined;
    const nextActivities = state.activities.map((act) => {
      if (act.id !== activityId) return act;
      return {
        ...act,
        equipmentRequirements: act.equipmentRequirements.map((req) => {
          if (req.id !== requirementId) return req;
          linkedEqId = req.equipmentId;
          return { ...req, readinessStatus: status, targetVesselId };
        }),
      };
    });

    const nextEquipment = state.equipment.map((eq) => {
      if (eq.id !== linkedEqId) return eq;
      let nextLoc = eq.whereabouts;
      if (status === 'Loaded on Vessel') nextLoc = 'Onboard Vessel';
      else if (status === 'Received on Rig') nextLoc = 'On Rig Deck';
      else if (status === 'Staging at Base') nextLoc = 'Quayside / Loadout Yard';
      return {
        ...eq,
        whereabouts: nextLoc,
        assignedVesselId: targetVesselId ?? eq.assignedVesselId,
      };
    });

    void commitMutation(
      { ...state, activities: nextActivities, equipment: nextEquipment },
      'LOADOUT_STATUS',
      `Updated loadout status to "${status}"`
    );
  };

  const handleUpdateEquipmentWhereabouts = (
    equipmentId: string,
    whereabouts: EquipmentWhereabouts,
    assignedVesselId?: string
  ) => {
    const nextEquipment = state.equipment.map((eq) =>
      eq.id === equipmentId ? { ...eq, whereabouts, assignedVesselId } : eq
    );
    void commitMutation(
      { ...state, equipment: nextEquipment },
      'EQUIP_WHEREABOUTS',
      `Updated equipment whereabouts to "${whereabouts}"`
    );
  };

  const handleLinkEquipmentToActivity = (
    activityId: string,
    equipmentId: string,
    quantity: number,
    targetVesselId?: string
  ) => {
    const nextActivities = state.activities.map((act) => {
      if (act.id !== activityId) return act;
      return {
        ...act,
        equipmentRequirements: [
          ...act.equipmentRequirements,
          {
            id: `req-${Date.now().toString(36)}`,
            equipmentId,
            quantity,
            targetVesselId,
            readinessStatus: 'Pending Call-Out' as LoadoutReadinessStatus,
          },
        ],
      };
    });
    void commitMutation(
      { ...state, activities: nextActivities },
      'EQUIP_CALLOUT_ADD',
      `Scheduled equipment call-out`
    );
  };

  // POB & Marine Handlers
  const handleAddPobMovement = (entry: Omit<PobMovement, 'id'>) => {
    const newEntry: PobMovement = {
      ...entry,
      id: `pob-${Date.now().toString(36)}`,
      routeGroup:
        entry.routeGroup ||
        (entry.transportMode === 'Chopper'
          ? 'Chopper via Harbor Helibase'
          : entry.transportMode === 'FCB'
            ? 'FCB via Terminal-A'
            : 'Vessel Transfer'),
      groupTone:
        entry.groupTone ||
        (entry.transportMode === 'Chopper'
          ? 'blue'
          : entry.transportMode === 'FCB'
            ? 'green'
            : 'cyan'),
    };
    void commitMutation(
      { ...state, pobMovements: [...state.pobMovements, newEntry] },
      'POB_ADD',
      `Logged ${entry.transportMode} pax (+${entry.mobCount}/-${entry.demobCount}) on ${entry.date}`
    );
  };

  const handleDeletePobMovement = (id: string) => {
    void commitMutation(
      { ...state, pobMovements: state.pobMovements.filter((p) => p.id !== id) },
      'POB_DELETE',
      `Removed POB movement entry`
    );
  };

  const handleAddVesselMovement = (entry: Omit<VesselMovement, 'id'>) => {
    const newLeg: VesselMovement = {
      ...entry,
      id: `vm-${Date.now().toString(36)}`,
    };
    void commitMutation(
      { ...state, vesselMovements: [...state.vesselMovements, newLeg] },
      'VESSEL_LEG_ADD',
      `Scheduled ${entry.operationType} leg on ${entry.etdDate}`
    );
  };

  const handleUpdateVesselMovementStatus = (id: string, status: VesselMovementStatus) => {
    void commitMutation(
      {
        ...state,
        vesselMovements: state.vesselMovements.map((vm) =>
          vm.id === id ? { ...vm, status } : vm
        ),
      },
      'VESSEL_LEG_STATUS',
      `Updated vessel leg status to ${status}`
    );
  };

  const handleDeleteVesselMovement = (id: string) => {
    void commitMutation(
      {
        ...state,
        vesselMovements: state.vesselMovements.filter((vm) => vm.id !== id),
      },
      'VESSEL_LEG_DELETE',
      `Deleted vessel leg`
    );
  };

  // Setup Modal & Board Header Save Handlers
  const handleSaveBoardHeader = (rig: RigDetails, asOfDate: string) => {
    const validDate = asOfDate || state.project.asOfDate;
    void commitMutation(
      {
        ...state,
        rig,
        project: { ...state.project, asOfDate: validDate },
      },
      'BOARD_HEADER_UPDATE',
      `Updated board header (${rig.wellId} / ${rig.rigName})`
    );
  };

  const handleSaveRigAndProject = (rig: RigDetails, project: ProjectDetails) => {
    setHorizon(project.defaultHorizon);
    void commitMutation(
      { ...state, rig, project },
      'CONFIG_UPDATE',
      `Updated Rig & Campaign configuration (${rig.rigName})`
    );
  };

  const handleSaveVessels = (vessels: Vessel[]) => {
    void commitMutation({ ...state, vessels }, 'VESSELS_MASTER', `Updated master vessels list`);
  };

  const handleSaveContractors = (contractors: Contractor[]) => {
    void commitMutation(
      { ...state, contractors },
      'CONTRACTORS_MASTER',
      `Updated contractors master list`
    );
  };

  const handleSaveEquipment = (equipment: EquipmentItem[]) => {
    void commitMutation(
      { ...state, equipment },
      'EQUIPMENT_MASTER',
      `Updated equipment master catalog`
    );
  };

  const handleSaveCustomTransportTypes = (customTransportTypes: string[]) => {
    void commitMutation(
      {
        ...state,
        project: {
          ...state.project,
          customTransportTypes,
        },
      },
      'TRANSPORT_TYPES_UPDATE',
      `Updated transportation types (${customTransportTypes.length} custom)`
    );
  };

  const handleSaveSetupAll = (payload: {
    rig: RigDetails;
    project: ProjectDetails;
    vessels: Vessel[];
    contractors: Contractor[];
    equipment: EquipmentItem[];
  }) => {
    setHorizon(payload.project.defaultHorizon);
    void commitMutation(
      {
        ...state,
        rig: payload.rig,
        project: payload.project,
        vessels: payload.vessels,
        contractors: payload.contractors,
        equipment: payload.equipment,
      },
      'CONFIG_UPDATE',
      `Updated Rig & Master configuration (${payload.rig.rigName})`
    );
  };

  const pendingCount = syncQueue.filter((q) => q.status === 'pending').length;

  const navItems: { id: MainTab; label: string }[] = [
    { id: 'board', label: 'Lookahead Board' },
    { id: 'dsv', label: 'DSV Input Sheet' },
    { id: 'logistics', label: 'Logistics & Imports' },
    { id: 'guide', label: 'User Guide' },
    ...(isAdmin ? [{ id: 'admin' as MainTab, label: 'Admin Licensing' }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B111A] dark:text-slate-100 print:min-h-0 print:block print:bg-white">
      {/* Top Navigation Bar */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1520]/95 backdrop-blur px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('board')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
        >
          RigLookahead Pro
        </button>

        <nav className="hidden lg:flex items-center gap-6 text-xs font-semibold">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`inline-flex items-center gap-1.5 py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === item.id
                  ? 'border-amber-500 text-slate-950 dark:text-amber-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.id === 'admin' && <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />}
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {/* Compact Cloud / Offline Status */}
          <div className="flex items-center gap-1.5 px-2 py-1 text-xs whitespace-nowrap">
            {isSyncing ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-sky-600 dark:text-sky-400">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span className="hidden sm:inline">Syncing</span>
              </span>
            ) : !effectiveOnline ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-amber-600 dark:text-amber-400">
                <CloudOff className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  Offline{pendingCount > 0 ? ` (${pendingCount})` : ''}
                </span>
              </span>
            ) : pendingCount > 0 ? (
              <button
                type="button"
                onClick={() => void triggerSync(state, true)}
                className="inline-flex items-center gap-1.5 font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                title="Click to sync pending edits"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Pending ({pendingCount})</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <Cloud className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{user ? 'Cloud Synced' : 'Local'}</span>
              </span>
            )}
          </div>

          {/* Google Account Auth */}
          {user ? (
            <div className="flex items-center gap-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs">
              <span className="hidden md:inline max-w-[140px] truncate font-medium text-slate-700 dark:text-slate-200">
                {user.email}
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title={`Sign out (${user.email || 'Account'})`}
                className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!effectiveOnline}
              onClick={() => void handleSignInGoogle()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5 text-amber-500" />
              Sign in (Gmail)
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="inline-flex items-center justify-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Switch Day/Night Contrast"
          >
            {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowSetupModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Setup</span>
          </button>
        </div>
      </header>

      {/* Mobile Navigation Bar */}
      <div className="no-print lg:hidden flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1520] px-3 py-2 text-xs font-semibold">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={`px-2.5 py-1 rounded whitespace-nowrap shrink-0 ${
              activeTab === item.id
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Auth Error Notice */}
      {authError && (
        <div className="no-print bg-rose-500/15 border-b border-rose-500/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-3">
          {authError.startsWith('UNAUTHORIZED_DOMAIN:') ? (
            <span>
              Google Sign-In blocked for domain{' '}
              <strong className="font-mono">
                {authError.replace('UNAUTHORIZED_DOMAIN:', '')}
              </strong>{' '}
              (<code className="font-mono">auth/unauthorized-domain</code>). Add this hostname in{' '}
              <a
                href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold hover:text-rose-900 dark:hover:text-white"
              >
                Firebase Console → Authentication → Settings → Authorized domains
              </a>
              .
            </span>
          ) : (
            <span>Google Sign-In error: {authError}</span>
          )}
          <button
            type="button"
            onClick={() => setAuthError(null)}
            className="font-bold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Cloud vs Local Merge Prompt */}
      {pendingCloudMerge && (
        <div className="no-print bg-sky-500/15 border-b border-sky-500/40 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-3">
          <span className="text-sky-200">
            Newer cloud campaign saved in your Gmail storage (updated{' '}
            {formatTimestampTime(pendingCloudMerge.cloudState.updatedAt)}). Which version would you like to keep?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                setState(pendingCloudMerge.cloudState);
                setHorizon(pendingCloudMerge.cloudState.project.defaultHorizon);
                setActiveShareCode(pendingCloudMerge.cloudShareCode);
                await saveCampaignState(pendingCloudMerge.cloudState);
                await clearSyncedOrAllQueue();
                setSyncQueue([]);
                setPendingCloudMerge(null);
              }}
              className="rounded bg-sky-500 px-3 py-1 font-bold text-slate-950 cursor-pointer"
            >
              Load Cloud Data
            </button>
            <button
              type="button"
              onClick={async () => {
                setPendingCloudMerge(null);
                await triggerSync(state);
              }}
              className="rounded border border-slate-400 px-3 py-1 font-semibold cursor-pointer"
            >
              Keep Local &amp; Push
            </button>
          </div>
        </div>
      )}

      {/* Streamlined Rolling Horizon & Date Ribbon */}
      <div className="no-print border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0E1520]/60 px-4 lg:px-6 py-2">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
              {([14, 21] as LookaheadHorizon[]).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => handleHorizonChange(h)}
                  className={`px-2.5 py-1 rounded-sm font-mono font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    horizon === h
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {h}-Day
                </button>
              ))}
            </div>

            <div className="inline-flex items-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
              <button
                type="button"
                onClick={() => stepAsOfDate(-1)}
                disabled={state.project.asOfDate <= state.project.campaignStartDate}
                className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                title="Step Back 1 Day"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <div className="px-2 flex items-center gap-1.5 border-x border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-400">As-Of:</span>
                <input
                  type="date"
                  value={state.project.asOfDate}
                  min={state.project.campaignStartDate}
                  max={state.project.campaignEndDate}
                  onChange={(e) => setAsOfDateDirect(e.target.value)}
                  className="bg-transparent font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 py-0.5 focus:outline-none tabular-nums"
                />
              </div>
              <button
                type="button"
                onClick={() => stepAsOfDate(1)}
                disabled={state.project.asOfDate >= state.project.campaignEndDate}
                className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                title="Advance 1 Day"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {state.project.asOfDate !== todayISO() && (
              <button
                type="button"
                onClick={() => setAsOfDateDirect(todayISO())}
                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Today ({formatShortDate(todayISO())})
              </button>
            )}
          </div>

          <PWAInstallButton
            hasPaidSubscription={hasPaidSubscription}
            isDeviceRegistered={isDeviceRegistered}
            isAdmin={isAdmin}
            registeredDeviceCount={registeredDeviceCount}
            maxDevices={maxDevices}
            onOpenSubscriptionModal={() => setShowSubscriptionModal(true)}
          />
        </div>
      </div>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-6 py-5 print:p-0 print:m-0 print:max-w-none print:flex-none">
        {activeTab === 'board' && (
          <LookaheadBoardView
            state={state}
            horizon={horizon}
            hasActiveShare={Boolean(activeShareCode)}
            onShareClick={() => setShowShareModal(true)}
            onSaveBoardHeader={handleSaveBoardHeader}
            onUpdateCustomTransportTypes={handleSaveCustomTransportTypes}
            onGoToDsvSheet={() => setActiveTab('dsv')}
            onPopulateSampleData={handlePopulateSampleData}
            onSelectOperationRow={(actId) => {
              setHighlightedActivityId(actId);
              setActiveTab('dsv');
            }}
            onUpdateWeather={handleUpdateWeather}
            onReplaceEquipmentDay={handleReplaceEquipmentDay}
            onReplaceVesselsDay={handleReplaceVesselsDay}
            onReplaceCrewDay={handleReplaceCrewDay}
          />
        )}

        {activeTab === 'dsv' && (
          <DsvInputSheetView
            state={state}
            highlightedActivityId={highlightedActivityId}
            isPaidUser={hasPaidSubscription}
            freeRowLimit={FREE_DSV_ACTIVITY_LIMIT}
            onOpenSubscriptionModal={() => setShowSubscriptionModal(true)}
            onReplaceAllActivities={handleReplaceAllActivities}
            onImportActivities={handleImportDsvActivities}
            onPopulateSampleData={handlePopulateSampleData}
            onSplitActivity={handleSplitActivity}
            onRecalculateSequence={handleRecalculateSequence}
          />
        )}

        {activeTab === 'logistics' && (
          <LogisticsAndLoadoutView
            state={state}
            horizon={horizon}
            onUpdateCustomTransportTypes={handleSaveCustomTransportTypes}
            onUpdateWeather={handleUpdateWeather}
            onUpsertVesselPlacement={handleUpsertVesselPlacement}
            onDeleteVesselPlacement={handleDeleteVesselPlacement}
            onBulkImportBoardLogistics={handleBulkImportBoardLogistics}
            onImportCrewMovements={handleImportCrewMovements}
            onImportEquipmentTransfers={handleImportEquipmentTransfers}
            onAddEquipmentTransfer={handleAddEquipmentTransfer}
            onDeleteEquipmentTransfer={handleDeleteEquipmentTransfer}
            onUpdateCalloutReadiness={handleUpdateCalloutReadiness}
            onUpdateEquipmentWhereabouts={handleUpdateEquipmentWhereabouts}
            onLinkEquipmentToActivity={handleLinkEquipmentToActivity}
            onAddPobMovement={handleAddPobMovement}
            onDeletePobMovement={handleDeletePobMovement}
            onAddVesselMovement={handleAddVesselMovement}
            onUpdateVesselMovementStatus={handleUpdateVesselMovementStatus}
            onDeleteVesselMovement={handleDeleteVesselMovement}
          />
        )}

        {activeTab === 'guide' && (
          <UserGuideView
            onNavigateTab={(tab) => setActiveTab(tab)}
            onOpenSetup={() => setShowSetupModal(true)}
            onOpenSubscription={() => setShowSubscriptionModal(true)}
          />
        )}

        {activeTab === 'admin' && isAdmin && user && (
          <AdminDashboardView adminUser={user} isOnline={effectiveOnline} />
        )}
      </main>

      {/* Clean Attribution Footer */}
      <footer className="no-print border-t border-slate-200 dark:border-slate-800/80 py-3 px-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
        RigLookahead Pro · Offline-First Drilling &amp; Well Operations Lookahead · Developed by{' '}
        <span className="font-semibold text-slate-700 dark:text-slate-200">Ammar Thaqif</span>
      </footer>

      {/* Live Share Modal */}
      {showShareModal && (
        <ShareBoardModal
          user={user}
          activeShareCode={activeShareCode}
          isPublishing={isPublishingShare}
          isOnline={effectiveOnline}
          onSignInGoogle={() => void handleSignInGoogle()}
          onPublishOrRefresh={handlePublishOrRefreshShare}
          onRevokeShare={handleRevokeShare}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {/* Subscription & Offline Licensing Modal */}
      {showSubscriptionModal && (
        <SubscriptionModal
          user={user}
          subscription={subscription}
          localDevice={localDevice}
          isOnline={effectiveOnline}
          onSignInGoogle={() => void handleSignInGoogle()}
          onSignOut={() => void handleSignOut()}
          onUpdateLocalDeviceLabel={(label) => {
            setLocalDevice(saveLocalDeviceLabel(label));
          }}
          onSubscriptionActivated={(sub) => {
            setSubscription(sub);
            if (user) saveVerifiedEntitlementCache(user, sub);
          }}
          onClose={() => setShowSubscriptionModal(false)}
        />
      )}

      {/* Master Setup Modal */}
      {showSetupModal && (
        <CampaignSetupModal
          state={state}
          syncQueue={syncQueue}
          syncLogs={syncLogs}
          isPaidUser={hasPaidSubscription}
          onOpenSubscriptionModal={() => setShowSubscriptionModal(true)}
          onClose={() => setShowSetupModal(false)}
          onSaveRigAndProject={handleSaveRigAndProject}
          onSaveVessels={handleSaveVessels}
          onSaveContractors={handleSaveContractors}
          onSaveEquipment={handleSaveEquipment}
          onSaveSetupAll={handleSaveSetupAll}
          onClearAllData={() => void handleClearAllData()}
          onPopulateSampleData={handlePopulateSampleData}
          onClearSyncLogs={() => void handleClearSyncLogsOnly()}
          onImportStateJson={(imported) => {
            if (!hasPaidSubscription) {
              setShowSubscriptionModal(true);
              return;
            }
            setHorizon(imported.project.defaultHorizon);
            void commitMutation(imported, 'CAMPAIGN_IMPORT', 'Imported campaign backup JSON');
          }}
        />
      )}
    </div>
  );
}
