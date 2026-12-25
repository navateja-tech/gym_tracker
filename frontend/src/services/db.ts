import Dexie, { Table } from 'dexie';
import { BodyweightLog, Exercise, Routine, SyncOutboxItem, WorkoutSession } from '../types';

export interface StoredRecord<T> {
  key: string; // `${userId}:${id}` for strict user isolation
  user_id: string;
  id: string;
  data: T;
  updated_at: string;
}

export interface KvRecord {
  key: string;
  value: string;
}

class GymTrackerDB extends Dexie {
  sessions!: Table<StoredRecord<WorkoutSession>, string>;
  routines!: Table<StoredRecord<Routine>, string>;
  exercises!: Table<StoredRecord<Exercise>, string>;
  bodyweightLogs!: Table<StoredRecord<BodyweightLog>, string>;
  outbox!: Table<SyncOutboxItem, number>;
  kv!: Table<KvRecord, string>;

  constructor() {
    super('GymTrackerDB_v2');
    this.version(1).stores({
      sessions: 'key, user_id, id, updated_at',
      routines: 'key, user_id, id, updated_at',
      exercises: 'key, user_id, id, updated_at',
      bodyweightLogs: 'key, user_id, id, updated_at',
      outbox: '++id, user_id, idempotency_key, entity_id, next_retry_at',
      kv: 'key',
    });
  }
}

export const db = new GymTrackerDB();

export const scopedKey = (userId: string, id: string) => `${userId}:${id}`;
