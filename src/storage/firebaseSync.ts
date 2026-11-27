import { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CampaignState,
  LookaheadHorizon,
  SharedLookaheadPayload,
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
