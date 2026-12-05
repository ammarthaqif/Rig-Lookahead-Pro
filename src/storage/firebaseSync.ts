import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  getDefaultMaxDevicesForPlan,
  getEffectiveMaxDevices,
  isSubscriptionExpired,
} from './offlineEntitlement';
import {
  AdminUserDirectoryEntry,
  CampaignState,
  LicenseKeyRecord,
  LicenseKeyStatus,
  LookaheadHorizon,
  RegisteredDevice,
  SharedLookaheadPayload,
  SubscriptionPlan,
  SubscriptionStatus,
  UserProfileRecord,
  UserSubscription,
} from '../types/operations';

const ACTIVE_CAMPAIGN_DOC_ID = 'active';
const SHORT_CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

function stripUndefined<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (input !== null && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return input;
}

export function generateShortCode(length = 7): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += SHORT_CODE_CHARS[bytes[i] % SHORT_CODE_CHARS.length];
  }
  return code;
}

export async function ensureUserProfileDoc(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const email = (user.email || '').slice(0, 254);
  const displayName = (user.displayName || user.email || 'Drilling Supervisor').slice(0, 120);
  const photoURL = user.photoURL ? user.photoURL.slice(0, 512) : undefined;

  try {
    const existing = await getDoc(userRef);
    if (!existing.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        email,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadUserCampaignFromCloud(uid: string): Promise<{
  campaign: CampaignState | null;
  activeShareCode: string | null;
}> {
  const path = `users/${uid}/campaigns/${ACTIVE_CAMPAIGN_DOC_ID}`;
  const campRef = doc(db, 'users', uid, 'campaigns', ACTIVE_CAMPAIGN_DOC_ID);

  try {
    const snap = await getDoc(campRef);
    if (!snap.exists()) {
      return { campaign: null, activeShareCode: null };
    }
    const data = snap.data() as Record<string, unknown>;
    const clientUpdatedAt =
      typeof data.clientUpdatedAt === 'string'
        ? data.clientUpdatedAt
        : new Date().toISOString();

    const campaign: CampaignState = {
      version: typeof data.version === 'number' ? data.version : 2,
      rig: data.rig as CampaignState['rig'],
      project: data.project as CampaignState['project'],
      vessels: (data.vessels as CampaignState['vessels']) || [],
      contractors: (data.contractors as CampaignState['contractors']) || [],
      equipment: (data.equipment as CampaignState['equipment']) || [],
      activities: (data.activities as CampaignState['activities']) || [],
      dailyWeather: (data.dailyWeather as CampaignState['dailyWeather']) || [],
      dailyVesselPlacements:
        (data.dailyVesselPlacements as CampaignState['dailyVesselPlacements']) || [],
      equipmentTransfers:
        (data.equipmentTransfers as CampaignState['equipmentTransfers']) || [],
      pobMovements: (data.pobMovements as CampaignState['pobMovements']) || [],
      vesselMovements: (data.vesselMovements as CampaignState['vesselMovements']) || [],
      snapshots: (data.snapshots as CampaignState['snapshots']) || [],
      lastSyncedAt: clientUpdatedAt,
      updatedAt: clientUpdatedAt,
    };

    const activeShareCode =
      typeof data.activeShareCode === 'string' && data.activeShareCode.trim().length > 0
        ? data.activeShareCode.trim()
        : null;

    return { campaign, activeShareCode };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

function buildCampaignCloudFields(
  state: CampaignState,
  activeShareCode?: string | null
) {
  return stripUndefined({
    version: state.version,
    rig: state.rig,
    project: state.project,
    vessels: state.vessels.slice(0, 200),
    contractors: state.contractors.slice(0, 200),
    equipment: state.equipment.slice(0, 500),
    activities: state.activities.slice(0, 1000),
    dailyWeather: state.dailyWeather.slice(0, 366),
    dailyVesselPlacements: state.dailyVesselPlacements.slice(0, 500),
    equipmentTransfers: state.equipmentTransfers.slice(0, 1000),
    pobMovements: state.pobMovements.slice(0, 1000),
    vesselMovements: state.vesselMovements.slice(0, 500),
    snapshots: state.snapshots.slice(-100),
    activeShareCode: (activeShareCode || '').slice(0, 24),
    clientUpdatedAt: (state.updatedAt || new Date().toISOString()).slice(0, 64),
  });
}

export async function saveUserCampaignToCloud(
  user: User,
  state: CampaignState,
  activeShareCode?: string | null
): Promise<{ syncedAt: string }> {
  const userRef = doc(db, 'users', user.uid);
  const campPath = `users/${user.uid}/campaigns/${ACTIVE_CAMPAIGN_DOC_ID}`;
  const campRef = doc(db, 'users', user.uid, 'campaigns', ACTIVE_CAMPAIGN_DOC_ID);
  const fields = buildCampaignCloudFields(state, activeShareCode);

  try {
    const [userSnap, campSnap] = await Promise.all([getDoc(userRef), getDoc(campRef)]);

    if (!userSnap.exists() && !campSnap.exists()) {
      const batch = writeBatch(db);
      const email = (user.email || '').slice(0, 254);
      const displayName = (user.displayName || user.email || 'Drilling Supervisor').slice(0, 120);
      const photoURL = user.photoURL ? user.photoURL.slice(0, 512) : undefined;
      batch.set(userRef, {
        uid: user.uid,
        email,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(campRef, {
        ...fields,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } else if (!campSnap.exists()) {
      await setDoc(campRef, {
        ...fields,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(campRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    }

    return { syncedAt: new Date().toISOString() };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, campPath);
  }
}

function buildSanitizedShareFields(
  state: CampaignState,
  horizon: LookaheadHorizon
) {
  return stripUndefined({
    rig: state.rig,
    project: {
      projectName: state.project.projectName,
      operatorField: state.project.operatorField,
      campaignStartDate: state.project.campaignStartDate,
      campaignEndDate: state.project.campaignEndDate,
      defaultHorizon: state.project.defaultHorizon,
      asOfDate: state.project.asOfDate,
      autoAdvanceMidnight: state.project.autoAdvanceMidnight,
      lastAutoAdvanceCheckDate: state.project.lastAutoAdvanceCheckDate,
      customTransportTypes: state.project.customTransportTypes || [],
    },
    horizon,
    activities: state.activities.slice(0, 1000),
    dailyWeather: state.dailyWeather.slice(0, 366),
    dailyVesselPlacements: state.dailyVesselPlacements.slice(0, 500),
    equipmentTransfers: state.equipmentTransfers.slice(0, 1000),
    pobMovements: state.pobMovements.slice(0, 1000),
    isActive: true,
    clientUpdatedAt: (state.updatedAt || new Date().toISOString()).slice(0, 64),
  });
}

export async function publishOrUpdateSharedLookahead(
  user: User,
  state: CampaignState,
  horizon: LookaheadHorizon,
  existingCode?: string | null
): Promise<string> {
  let code =
    existingCode && /^[a-zA-Z0-9]{5,12}$/.test(existingCode)
      ? existingCode
      : generateShortCode(7);

  const shareFields = buildSanitizedShareFields(state, horizon);
  const sharePath = `sharedLookaheads/${code}`;
  let shareRef = doc(db, 'sharedLookaheads', code);

  try {
    let existingSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
    try {
      existingSnap = await getDoc(shareRef);
    } catch {
      existingSnap = null;
    }

    if (existingSnap && existingSnap.exists()) {
      const data = existingSnap.data() as { ownerUid?: string };
      if (data.ownerUid === user.uid) {
        await updateDoc(shareRef, {
          ...shareFields,
          updatedAt: serverTimestamp(),
        });
      } else {
        code = generateShortCode(7);
        shareRef = doc(db, 'sharedLookaheads', code);
        await setDoc(shareRef, {
          shortCode: code,
          ownerUid: user.uid,
          ...shareFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(shareRef, {
        shortCode: code,
        ownerUid: user.uid,
        ...shareFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Persist activeShareCode on private campaign doc as well
    await saveUserCampaignToCloud(user, state, code);
    return code;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, sharePath);
  }
}

export async function revokeSharedLookahead(
  user: User,
  state: CampaignState,
  shortCode: string
): Promise<void> {
  const sharePath = `sharedLookaheads/${shortCode}`;
  const shareRef = doc(db, 'sharedLookaheads', shortCode);

  try {
    const snap = await getDoc(shareRef);
    if (snap.exists() && (snap.data() as { ownerUid?: string }).ownerUid === user.uid) {
      await updateDoc(shareRef, {
        isActive: false,
        updatedAt: serverTimestamp(),
      });
    }
    await saveUserCampaignToCloud(user, state, '');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, sharePath);
  }
}

export function subscribeToSharedLookahead(
  shortCode: string,
  onUpdate: (payload: SharedLookaheadPayload | null) => void,
  onUnavailable: (reason: string) => void
): () => void {
  if (!/^[a-zA-Z0-9]{5,12}$/.test(shortCode)) {
    onUnavailable('Invalid Lookahead share code format.');
    return () => {};
  }

  const shareRef = doc(db, 'sharedLookaheads', shortCode);
  return onSnapshot(
    shareRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        onUnavailable('This live Lookahead link does not exist or has been revoked.');
        return;
      }
      const data = snapshot.data() as SharedLookaheadPayload;
      if (!data.isActive) {
        onUpdate(null);
        onUnavailable('This live Lookahead link has been deactivated by the Drilling Supervisor.');
        return;
      }
      onUpdate(data);
    },
    (error) => {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
        onUnavailable('This live Lookahead link is unavailable or has been revoked.');
      } else {
        onUnavailable(`Unable to load live Lookahead Board (${msg}).`);
      }
    }
  );
}

function toIsoOrNull(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim().length > 0) return val;
  return null;
}

function normalizeRegisteredDevices(raw: unknown): RegisteredDevice[] {
  if (!Array.isArray(raw)) return [];
  const devices: RegisteredDevice[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id) continue;
    devices.push({
      id: id.slice(0, 64),
      label: (typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : 'Workstation').slice(0, 80),
      platform: (typeof rec.platform === 'string' && rec.platform.trim() ? rec.platform.trim() : 'Browser').slice(0, 60),
      registeredAt: typeof rec.registeredAt === 'string' ? rec.registeredAt.slice(0, 40) : '',
      lastSeenAt: typeof rec.lastSeenAt === 'string' ? rec.lastSeenAt.slice(0, 40) : '',
    });
  }
  return devices.slice(0, 50);
}

function mapDocToSubscription(uid: string, data: Record<string, unknown>): UserSubscription {
  const plan = (data.plan as SubscriptionPlan) || 'free';
  return {
    uid: typeof data.uid === 'string' ? data.uid : uid,
    email: typeof data.email === 'string' ? data.email : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    plan,
    status: (data.status as SubscriptionStatus) || 'inactive',
    offlineEnabled: Boolean(data.offlineEnabled),
    licenseKey: typeof data.licenseKey === 'string' ? data.licenseKey : '',
    maxRigs: typeof data.maxRigs === 'number' ? data.maxRigs : 1,
    maxDevices:
      typeof data.maxDevices === 'number'
        ? data.maxDevices
        : getDefaultMaxDevicesForPlan(plan),
    registeredDevices: normalizeRegisteredDevices(data.registeredDevices),
    expiresAt: toIsoOrNull(data.expiresAt),
    notes: typeof data.notes === 'string' ? data.notes : '',
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
    createdAt: toIsoOrNull(data.createdAt),
    updatedAt: toIsoOrNull(data.updatedAt),
  };
}

function mapDocToLicense(code: string, data: Record<string, unknown>): LicenseKeyRecord {
  const plan = (data.plan as Exclude<SubscriptionPlan, 'free'>) || 'pro_monthly';
  return {
    code: typeof data.code === 'string' ? data.code : code,
    plan,
    durationDays: typeof data.durationDays === 'number' ? data.durationDays : 30,
    maxRigs: typeof data.maxRigs === 'number' ? data.maxRigs : 1,
    maxDevices:
      typeof data.maxDevices === 'number'
        ? data.maxDevices
        : getDefaultMaxDevicesForPlan(plan),
    status: (data.status as LicenseKeyStatus) || 'unused',
    issuedToEmail: typeof data.issuedToEmail === 'string' ? data.issuedToEmail : '',
    redeemedByUid: typeof data.redeemedByUid === 'string' ? data.redeemedByUid : '',
    redeemedByEmail: typeof data.redeemedByEmail === 'string' ? data.redeemedByEmail : '',
    redeemedAt: toIsoOrNull(data.redeemedAt),
    notes: typeof data.notes === 'string' ? data.notes : '',
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
    createdAt: toIsoOrNull(data.createdAt),
    updatedAt: toIsoOrNull(data.updatedAt),
  };
}

export function subscribeToOwnSubscription(
  uid: string,
  onUpdate: (subscription: UserSubscription | null) => void,
  onError?: (error: unknown) => void
): () => void {
  const subRef = doc(db, 'subscriptions', uid);
  return onSnapshot(
    subRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapDocToSubscription(uid, snapshot.data() as Record<string, unknown>));
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

export async function redeemLicenseKey(
  user: User,
  rawCode: string
): Promise<UserSubscription> {
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,32}$/.test(code)) {
    throw new Error('Invalid license key format. Expected e.g. RLP-XXXX-XXXX.');
  }
  const userEmail = (user.email || '').trim().toLowerCase();
  if (!userEmail || !user.emailVerified) {
    throw new Error('A verified Google / Gmail account is required to activate a license key.');
  }
  const displayName = (user.displayName || userEmail || 'Drilling Supervisor').slice(0, 120);

  const licRef = doc(db, 'licenses', code);
  const subRef = doc(db, 'subscriptions', user.uid);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [licSnap, subSnap] = await Promise.all([tx.get(licRef), tx.get(subRef)]);
      if (!licSnap.exists()) {
        throw new Error('License key not found, already used, or restricted.');
      }
      const licData = licSnap.data() as Record<string, unknown>;
      const lic = mapDocToLicense(code, licData);
      if (lic.status !== 'unused') {
        throw new Error(`This license key has already been ${lic.status}.`);
      }
      if (lic.issuedToEmail && lic.issuedToEmail.toLowerCase() !== userEmail) {
        throw new Error(`This license key is issued exclusively to ${lic.issuedToEmail}.`);
      }

      const licMaxDevices =
        typeof lic.maxDevices === 'number'
          ? lic.maxDevices
          : getDefaultMaxDevicesForPlan(lic.plan);

      const expiresDate =
        lic.durationDays > 0
          ? new Date(Date.now() + lic.durationDays * 86400 * 1000)
          : null;
      const expiresTs = expiresDate ? Timestamp.fromDate(expiresDate) : null;

      tx.update(licRef, {
        status: 'redeemed',
        redeemedByUid: user.uid,
        redeemedByEmail: userEmail,
        redeemedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const existingDevices = subSnap.exists()
        ? normalizeRegisteredDevices(
            (subSnap.data() as Record<string, unknown>).registeredDevices
          )
        : [];

      if (!subSnap.exists()) {
        tx.set(subRef, {
          uid: user.uid,
          email: userEmail.slice(0, 254),
          displayName,
          plan: lic.plan,
          status: 'active',
          offlineEnabled: true,
          licenseKey: code,
          maxRigs: lic.maxRigs,
          maxDevices: licMaxDevices,
          registeredDevices: [],
          expiresAt: expiresTs,
          notes: '',
          updatedBy: userEmail.slice(0, 254),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(subRef, {
          email: userEmail.slice(0, 254),
          displayName,
          plan: lic.plan,
          status: 'active',
          offlineEnabled: true,
          licenseKey: code,
          maxRigs: lic.maxRigs,
          maxDevices: licMaxDevices,
          expiresAt: expiresTs,
          updatedBy: userEmail.slice(0, 254),
          updatedAt: serverTimestamp(),
        });
      }

      return {
        uid: user.uid,
        email: userEmail,
        displayName,
        plan: lic.plan,
        status: 'active' as SubscriptionStatus,
        offlineEnabled: true,
        licenseKey: code,
        maxRigs: lic.maxRigs,
        maxDevices: licMaxDevices,
        registeredDevices: existingDevices,
        expiresAt: expiresDate ? expiresDate.toISOString() : null,
        notes: subSnap.exists()
          ? String((subSnap.data() as Record<string, unknown>).notes || '')
          : '',
        updatedBy: userEmail,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    });

    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      throw new Error('License key not found, already redeemed, or assigned to another email.');
    }
    throw err;
  }
}

export async function registerOfflineDevice(
  user: User,
  device: { id: string; label: string; platform: string }
): Promise<UserSubscription> {
  if (!user.emailVerified) {
    throw new Error('A verified Google / Gmail account is required to register an offline device.');
  }
  const cleanId = device.id.trim().slice(0, 64);
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(cleanId)) {
    throw new Error('Invalid device identifier.');
  }
  const cleanLabel = (device.label.trim() || device.platform.trim() || 'Rig Workstation').slice(
    0,
    80
  );
  const cleanPlatform = (device.platform.trim() || 'Workstation').slice(0, 60);
  const subPath = `subscriptions/${user.uid}`;
  const subRef = doc(db, 'subscriptions', user.uid);

  let isDomainValidationError = false;
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(subRef);
      if (!snap.exists()) {
        isDomainValidationError = true;
        throw new Error('An active paid subscription is required to register an offline device.');
      }

      const sub = mapDocToSubscription(user.uid, snap.data() as Record<string, unknown>);
      if (
        sub.plan === 'free' ||
        !sub.offlineEnabled ||
        (sub.status !== 'active' && sub.status !== 'trial') ||
        isSubscriptionExpired(sub.expiresAt)
      ) {
        isDomainValidationError = true;
        throw new Error('Your subscription must be active and offline-enabled to register a device.');
      }

      const maxDevices = getEffectiveMaxDevices(sub, user);
      if (maxDevices <= 0) {
        isDomainValidationError = true;
        throw new Error('Your current subscription package allows 0 offline devices.');
      }

      const nowIso = new Date().toISOString().slice(0, 40);
      const existingList = [...sub.registeredDevices];
      const existingIdx = existingList.findIndex((d) => d.id === cleanId);

      let nextDevices: RegisteredDevice[];
      if (existingIdx >= 0) {
        existingList[existingIdx] = {
          ...existingList[existingIdx],
          label: cleanLabel,
          platform: cleanPlatform,
          lastSeenAt: nowIso,
        };
        nextDevices = existingList;
      } else {
        if (existingList.length >= maxDevices) {
          isDomainValidationError = true;
          throw new Error(
            `Device limit reached (${existingList.length}/${maxDevices}). Remove an existing device or upgrade your package.`
          );
        }
        nextDevices = [
          ...existingList,
          {
            id: cleanId,
            label: cleanLabel,
            platform: cleanPlatform,
            registeredAt: nowIso,
            lastSeenAt: nowIso,
          },
        ];
      }

      if (nextDevices.length > maxDevices) {
        isDomainValidationError = true;
        throw new Error(
          `Registered devices (${nextDevices.length}) exceed your package limit (${maxDevices}). Please remove older devices first.`
        );
      }

      tx.update(subRef, {
        registeredDevices: nextDevices,
        updatedAt: serverTimestamp(),
      });

      return {
        ...sub,
        registeredDevices: nextDevices,
        updatedAt: nowIso,
      };
    });
  } catch (err) {
    if (isDomainValidationError) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      handleFirestoreError(err, OperationType.UPDATE, subPath);
    }
    throw err;
  }
}

export async function unregisterOfflineDevice(
  user: User,
  deviceId: string
): Promise<UserSubscription | null> {
  const subPath = `subscriptions/${user.uid}`;
  const subRef = doc(db, 'subscriptions', user.uid);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(subRef);
      if (!snap.exists()) return null;
      const sub = mapDocToSubscription(user.uid, snap.data() as Record<string, unknown>);
      const nextDevices = sub.registeredDevices.filter((d) => d.id !== deviceId);
      if (nextDevices.length === sub.registeredDevices.length) {
        return sub;
      }
      tx.update(subRef, {
        registeredDevices: nextDevices,
        updatedAt: serverTimestamp(),
      });
      return {
        ...sub,
        registeredDevices: nextDevices,
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, subPath);
  }
}

export async function adminRemoveUserDevice(
  targetUid: string,
  deviceId: string
): Promise<UserSubscription | null> {
  const subPath = `subscriptions/${targetUid}`;
  const subRef = doc(db, 'subscriptions', targetUid);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(subRef);
      if (!snap.exists()) return null;
      const sub = mapDocToSubscription(targetUid, snap.data() as Record<string, unknown>);
      const nextDevices = sub.registeredDevices.filter((d) => d.id !== deviceId);
      if (nextDevices.length === sub.registeredDevices.length) {
        return sub;
      }
      tx.update(subRef, {
        registeredDevices: nextDevices,
        updatedAt: serverTimestamp(),
      });
      return {
        ...sub,
        registeredDevices: nextDevices,
        updatedAt: new Date().toISOString(),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, subPath);
  }
}

export async function fetchAdminUsersAndSubscriptions(): Promise<AdminUserDirectoryEntry[]> {
  try {
    const [usersSnap, subsSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'subscriptions')),
    ]);

    const userMap = new Map<string, UserProfileRecord>();
    usersSnap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      userMap.set(d.id, {
        uid: d.id,
        email: typeof data.email === 'string' ? data.email : '',
        displayName: typeof data.displayName === 'string' ? data.displayName : '',
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        createdAt: toIsoOrNull(data.createdAt),
        updatedAt: toIsoOrNull(data.updatedAt),
      });
    });

    const subMap = new Map<string, UserSubscription>();
    subsSnap.forEach((d) => {
      subMap.set(d.id, mapDocToSubscription(d.id, d.data() as Record<string, unknown>));
    });

    const allUids = new Set<string>([...userMap.keys(), ...subMap.keys()]);
    const entries: AdminUserDirectoryEntry[] = [];

    allUids.forEach((uid) => {
      const profile = userMap.get(uid);
      const sub = subMap.get(uid) || null;
      entries.push({
        uid,
        email: profile?.email || sub?.email || '',
        displayName: profile?.displayName || sub?.displayName || 'Unknown User',
        photoURL: profile?.photoURL,
        profileCreatedAt: profile?.createdAt || sub?.createdAt || null,
        subscription: sub,
      });
    });

    entries.sort((a, b) => a.email.localeCompare(b.email));
    return entries;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users+subscriptions');
  }
}

export async function adminUpsertUserSubscription(
  adminUser: User,
  target: { uid: string; email: string; displayName: string },
  updates: {
    plan: SubscriptionPlan;
    status: SubscriptionStatus;
    offlineEnabled: boolean;
    maxRigs: number;
    maxDevices: number;
    expiresAt: string | null;
    licenseKey?: string;
    notes: string;
  }
): Promise<UserSubscription> {
  const path = `subscriptions/${target.uid}`;
  const subRef = doc(db, 'subscriptions', target.uid);
  const adminEmail = (adminUser.email || '').trim().toLowerCase().slice(0, 254);
  const targetEmail = target.email.trim().toLowerCase().slice(0, 254);
  const targetName = (target.displayName || targetEmail || 'Drilling Supervisor').slice(0, 120);
  const expiresTs = updates.expiresAt ? Timestamp.fromDate(new Date(updates.expiresAt)) : null;
  const maxRigs = Math.min(100, Math.max(1, Math.round(updates.maxRigs || 1)));
  const maxDevices =
    updates.plan === 'free'
      ? 0
      : Math.min(
          50,
          Math.max(
            0,
            Math.round(
              typeof updates.maxDevices === 'number'
                ? updates.maxDevices
                : getDefaultMaxDevicesForPlan(updates.plan)
            )
          )
        );
  const licenseKey = (updates.licenseKey || '').trim().toUpperCase().slice(0, 32);
  const notes = (updates.notes || '').slice(0, 500);

  try {
    const existing = await getDoc(subRef);
    const existingDevices = existing.exists()
      ? normalizeRegisteredDevices((existing.data() as Record<string, unknown>).registeredDevices)
      : [];

    if (!existing.exists()) {
      await setDoc(subRef, {
        uid: target.uid,
        email: targetEmail,
        displayName: targetName,
        plan: updates.plan,
        status: updates.status,
        offlineEnabled: updates.offlineEnabled,
        licenseKey,
        maxRigs,
        maxDevices,
        registeredDevices: [],
        expiresAt: expiresTs,
        notes,
        updatedBy: adminEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(subRef, {
        email: targetEmail,
        displayName: targetName,
        plan: updates.plan,
        status: updates.status,
        offlineEnabled: updates.offlineEnabled,
        licenseKey,
        maxRigs,
        maxDevices,
        expiresAt: expiresTs,
        notes,
        updatedBy: adminEmail,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      uid: target.uid,
      email: targetEmail,
      displayName: targetName,
      plan: updates.plan,
      status: updates.status,
      offlineEnabled: updates.offlineEnabled,
      licenseKey,
      maxRigs,
      maxDevices,
      registeredDevices: existingDevices,
      expiresAt: updates.expiresAt,
      notes,
      updatedBy: adminEmail,
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function generateLicenseKeyCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let p1 = '';
  let p2 = '';
  for (let i = 0; i < 4; i++) p1 += chars[bytes[i] % chars.length];
  for (let i = 4; i < 8; i++) p2 += chars[bytes[i] % chars.length];
  return `RLP-${p1}-${p2}`;
}

export async function fetchAdminLicenses(): Promise<LicenseKeyRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'licenses'));
    const list: LicenseKeyRecord[] = [];
    snap.forEach((d) => {
      list.push(mapDocToLicense(d.id, d.data() as Record<string, unknown>));
    });
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'licenses');
  }
}

export async function adminCreateLicenseKey(
  adminUser: User,
  input: {
    plan: Exclude<SubscriptionPlan, 'free'>;
    durationDays: number;
    maxRigs: number;
    maxDevices: number;
    issuedToEmail: string;
    notes: string;
  }
): Promise<LicenseKeyRecord> {
  const code = generateLicenseKeyCode();
  const path = `licenses/${code}`;
  const licRef = doc(db, 'licenses', code);
  const adminEmail = (adminUser.email || '').trim().toLowerCase().slice(0, 254);
  const issuedToEmail = input.issuedToEmail.trim().toLowerCase().slice(0, 254);
  const durationDays = Math.min(3650, Math.max(0, Math.round(input.durationDays)));
  const maxRigs = Math.min(100, Math.max(1, Math.round(input.maxRigs || 1)));
  const maxDevices = Math.min(
    50,
    Math.max(1, Math.round(input.maxDevices || getDefaultMaxDevicesForPlan(input.plan)))
  );
  const notes = input.notes.trim().slice(0, 500);

  try {
    await setDoc(licRef, {
      code,
      plan: input.plan,
      durationDays,
      maxRigs,
      maxDevices,
      status: 'unused',
      issuedToEmail,
      redeemedByUid: '',
      redeemedByEmail: '',
      redeemedAt: null,
      notes,
      createdBy: adminEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      code,
      plan: input.plan,
      durationDays,
      maxRigs,
      maxDevices,
      status: 'unused',
      issuedToEmail,
      redeemedByUid: '',
      redeemedByEmail: '',
      redeemedAt: null,
      notes,
      createdBy: adminEmail,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function adminRevokeLicenseKey(code: string): Promise<void> {
  const path = `licenses/${code}`;
  try {
    await updateDoc(doc(db, 'licenses', code), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminDeleteLicenseKey(code: string): Promise<void> {
  const path = `licenses/${code}`;
  try {
    await deleteDoc(doc(db, 'licenses', code));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

