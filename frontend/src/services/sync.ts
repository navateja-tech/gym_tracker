import { apiRequest } from './api';
import { db, scopedKey } from './db';
import { BodyweightLog, SyncConflict, SyncOutboxItem, SyncStatus, WorkoutSession } from '../types';

export async function enqueueSyncOperation(
  userId: string,
  entityType: 'workout_session' | 'bodyweight_log',
  entityId: string,
  operation: 'upsert' | 'delete',
  baseVersion: number,
  payload: Record<string, unknown>
): Promise<void> {
  const item: SyncOutboxItem = {
    user_id: userId,
    idempotency_key: `${entityType}:${entityId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
    entity_type: entityType,
    entity_id: entityId,
    operation,
    base_version: baseVersion,
    payload,
    attempts: 0,
    next_retry_at: Date.now(),
    created_at: new Date().toISOString(),
  };
  await db.outbox.add(item);
}

export async function getPendingOutboxCount(userId: string): Promise<number> {
  return db.outbox.where('user_id').equals(userId).count();
}

export async function runSyncCycle(
  userId: string,
  onStatus?: (status: SyncStatus, info?: { lastSyncAt?: string; conflicts?: SyncConflict[]; pending?: number }) => void
): Promise<{ ok: boolean; status: SyncStatus }> {
  if (!navigator.onLine) {
    const pending = await getPendingOutboxCount(userId);
    onStatus?.('offline', { pending });
    return { ok: false, status: 'offline' };
  }

  onStatus?.('syncing');

  try {
    const pendingOps = await db.outbox.where('user_id').equals(userId).toArray();
    let detectedConflicts: SyncConflict[] = [];

    if (pendingOps.length > 0) {
      const pushRes = await apiRequest<{
        results: Array<{
          idempotency_key: string;
          entity_type: string;
          entity_id: string;
          status: string;
          version?: number;
        }>;
        conflicts: SyncConflict[];
        server_time: string;
      }>('/api/v1/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          operations: pendingOps.map((o) => ({
            idempotency_key: o.idempotency_key,
            entity_type: o.entity_type,
            entity_id: o.entity_id,
            operation: o.operation,
            base_version: o.base_version,
            payload: o.payload,
          })),
        }),
      });

      const completedKeys = new Set(
        pushRes.results.filter((r) => r.status === 'applied' || r.status === 'conflict').map((r) => r.idempotency_key)
      );
      for (const op of pendingOps) {
        if (op.id !== undefined && completedKeys.has(op.idempotency_key)) {
          await db.outbox.delete(op.id);
        }
      }
      detectedConflicts = pushRes.conflicts || [];
    }

    const cursorKey = `sync_cursor:${userId}`;
    const lastCursor = (await db.kv.get(cursorKey))?.value;
    const pullUrl = lastCursor
      ? `/api/v1/sync/pull?since=${encodeURIComponent(lastCursor)}`
      : '/api/v1/sync/pull';

    const pullRes = await apiRequest<{
      server_time: string;
      workout_sessions: Array<WorkoutSession & { deleted_at?: string | null }>;
      bodyweight_logs: Array<BodyweightLog & { deleted_at?: string | null }>;
      conflicts: SyncConflict[];
    }>(pullUrl);

    for (const s of pullRes.workout_sessions) {
      const key = scopedKey(userId, s.id);
      if (s.deleted_at) {
        await db.sessions.delete(key);
      } else {
        await db.sessions.put({
          key,
          user_id: userId,
          id: s.id,
          data: s,
          updated_at: s.updated_at || pullRes.server_time,
        });
      }
    }

    for (const b of pullRes.bodyweight_logs) {
      const key = scopedKey(userId, b.id);
      if (b.deleted_at) {
        await db.bodyweightLogs.delete(key);
      } else {
        await db.bodyweightLogs.put({
          key,
          user_id: userId,
          id: b.id,
          data: b,
          updated_at: pullRes.server_time,
        });
      }
    }

    await db.kv.put({ key: cursorKey, value: pullRes.server_time });
    const remainingPending = await getPendingOutboxCount(userId);
    const allConflicts = pullRes.conflicts.length > 0 ? pullRes.conflicts : detectedConflicts;

    if (allConflicts.length > 0) {
      onStatus?.('conflict', { lastSyncAt: pullRes.server_time, conflicts: allConflicts, pending: remainingPending });
      return { ok: true, status: 'conflict' };
    }

    if (remainingPending > 0) {
      onStatus?.('pending', { lastSyncAt: pullRes.server_time, pending: remainingPending });
      return { ok: true, status: 'pending' };
    }

    onStatus?.('synced', { lastSyncAt: pullRes.server_time, conflicts: [], pending: 0 });
    return { ok: true, status: 'synced' };
  } catch (err) {
    // Exponential backoff metadata update
    const pendingOps = await db.outbox.where('user_id').equals(userId).toArray();
    const message = err instanceof Error ? err.message : 'Sync failed';
    for (const op of pendingOps) {
      if (op.id !== undefined) {
        const attempts = op.attempts + 1;
        const backoffMs = Math.min(60000, 2000 * Math.pow(2, attempts - 1));
        await db.outbox.update(op.id, {
          attempts,
          next_retry_at: Date.now() + backoffMs,
          last_error: message,
        });
      }
    }
    const status: SyncStatus = navigator.onLine ? 'failed' : 'offline';
    onStatus?.(status, { pending: pendingOps.length });
    return { ok: false, status };
  }
}
