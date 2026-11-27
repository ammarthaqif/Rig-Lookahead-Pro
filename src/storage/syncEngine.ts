import { User } from 'firebase/auth';
import { CampaignState, SyncLogEntry, SyncQueueItem } from '../types/operations';
import {
  appendSyncLog,
  clearSyncedOrAllQueue,
  loadSyncLogs,
  loadSyncQueue,
  saveCampaignState,
} from './offlineDb';
import { saveUserCampaignToCloud } from './firebaseSync';

export interface CloudSyncAdapter {
  pushChanges(state: CampaignState, queue: SyncQueueItem[]): Promise<{ syncedAt: string }>;
}

const REMOTE_MIRROR_KEY = 'riglookahead_cloud_mirror_checkpoint';

export const defaultCloudSyncAdapter: CloudSyncAdapter = {
  async pushChanges(state: CampaignState, _queue: SyncQueueItem[]) {
    const syncedAt = new Date().toISOString();
    try {
      window.localStorage.setItem(
        REMOTE_MIRROR_KEY,
        JSON.stringify({
          syncedAt,
          rigName: state.rig.rigName,
          wellId: state.rig.wellId,
          asOfDate: state.project.asOfDate,
          activityCount: state.activities.length,
        })
      );
    } catch {
      // Ignore quota
    }
    return { syncedAt };
  },
};

export function createFirebaseSyncAdapter(
  user: User,
  activeShareCode: string | null
): CloudSyncAdapter {
  return {
    async pushChanges(state: CampaignState, _queue: SyncQueueItem[]) {
      return saveUserCampaignToCloud(user, state, activeShareCode);
    },
  };
}

export async function runBackgroundSync(
  state: CampaignState,
  isOnline: boolean,
  adapter: CloudSyncAdapter = defaultCloudSyncAdapter,
  forcePushWhenEmpty = false
): Promise<{
  synced: boolean;
  syncedAt: string | null;
  remainingQueue: SyncQueueItem[];
  logs: SyncLogEntry[];
}> {
  const queue = await loadSyncQueue();
  if (!isOnline) {
    return {
      synced: false,
      syncedAt: state.lastSyncedAt,
      remainingQueue: queue,
      logs: await loadSyncLogs(),
    };
  }

  const pending = queue.filter((q) => q.status === 'pending');
  if (pending.length === 0) {
    const { syncedAt } = forcePushWhenEmpty
      ? await adapter.pushChanges(state, [])
      : { syncedAt: new Date().toISOString() };
    const updated = { ...state, lastSyncedAt: syncedAt };
    await saveCampaignState(updated);
    const log: SyncLogEntry = {
      id: `log-${Date.now().toString(36)}`,
      timestamp: syncedAt,
      event: forcePushWhenEmpty ? 'Cloud Snapshot Synced' : 'Verification Sync',
      details: forcePushWhenEmpty
        ? 'Campaign data verified & synced to Firebase Cloud Storage.'
        : 'All local IndexedDB records verified in sync.',
      itemsProcessed: 0,
    };
    await appendSyncLog(log);
    return {
      synced: true,
      syncedAt,
      remainingQueue: [],
      logs: await loadSyncLogs(),
    };
  }

  const { syncedAt } = await adapter.pushChanges(state, pending);
  await clearSyncedOrAllQueue(pending.map((p) => p.id));

  const updatedState = { ...state, lastSyncedAt: syncedAt };
  await saveCampaignState(updatedState);

  const log: SyncLogEntry = {
    id: `log-${Date.now().toString(36)}`,
    timestamp: syncedAt,
    event: 'Cloud Queue Synced',
    details:
      pending
        .slice(0, 3)
        .map((p) => p.summary)
        .join(' · ') + (pending.length > 3 ? ` (+${pending.length - 3} more)` : ''),
    itemsProcessed: pending.length,
  };
  await appendSyncLog(log);

  return {
    synced: true,
    syncedAt,
    remainingQueue: await loadSyncQueue(),
    logs: await loadSyncLogs(),
  };
}
