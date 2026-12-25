import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp, Repeat, Search, Trash2 } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { WorkoutSession } from '../types';
import { displayWeight, formatDateShort, formatDuration, todayIso } from '../utils/format';
import { calculateSessionVolumeKg } from '../utils/progression';

export function HistoryPage() {
  const navigate = useNavigate();
  const { user, sessions, upsertSessionLocal, removeSessionLocal, setSyncState } = useAppStore();
  const unit = user?.preferences?.unit_system || 'kg';
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions
      .filter((s) => s.status === 'completed')
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.exercises.some((we) => we.exercise_name_snapshot.toLowerCase().includes(q))
        );
      });
  }, [sessions, search]);

  const handleDelete = async (session: WorkoutSession) => {
    if (!user) return;
    if (!window.confirm(`Delete "${session.name}" from ${formatDateShort(session.workout_date)}?`)) return;
    await db.sessions.delete(scopedKey(user.id, session.id));
    await enqueueSyncOperation(user.id, 'workout_session', session.id, 'delete', session.version, {});
    removeSessionLocal(session.id);
    if (navigator.onLine) {
      runSyncCycle(user.id, (st, info) => setSyncState(st, info));
    }
  };

  const handleRepeat = async (src: WorkoutSession) => {
    if (!user) return;
    const nowIso = new Date().toISOString();
    const newId = crypto.randomUUID();
    const copy: WorkoutSession = {
      id: newId,
      routine_id: src.routine_id,
      routine_day_id: src.routine_day_id,
      name: src.name,
      status: 'in_progress',
      workout_date: todayIso(),
      started_at: nowIso,
      total_paused_seconds: 0,
      notes: '',
      version: 1,
      created_at: nowIso,
      updated_at: nowIso,
      exercises: src.exercises.map((we, idx) => ({
        ...we,
        id: crypto.randomUUID(),
        session_id: newId,
        order_index: idx,
        is_completed: false,
        is_skipped: false,
        sets: we.sets.map((st, sIdx) => ({
          ...st,
          id: crypto.randomUUID(),
          set_number: sIdx + 1,
          is_completed: false,
          completed_at: null,
        })),
      })),
    };
    await db.sessions.put({
      key: scopedKey(user.id, copy.id),
      user_id: user.id,
      id: copy.id,
      data: copy,
      updated_at: nowIso,
    });
    await enqueueSyncOperation(user.id, 'workout_session', copy.id, 'upsert', 0, copy as unknown as Record<string, unknown>);
    upsertSessionLocal(copy);
    navigate(`/workout/${copy.id}`);
  };

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 pt-4 safe-top">
      <h1 className="text-2xl font-bold text-textPrimary">History</h1>

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-textSecondary" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search workouts or exercises…"
          className="min-h-[44px] w-full rounded-card border border-borderSubtle bg-surface pl-10 pr-3 text-sm text-textPrimary outline-none focus:border-accent"
        />
      </div>

      <div className="mt-4 space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-card border border-borderSubtle bg-surface py-12 text-center">
            <p className="text-sm text-textSecondary">No completed workouts yet.</p>
          </div>
        ) : (
          filtered.map((s) => {
            const isOpen = expandedId === s.id;
            const volKg = calculateSessionVolumeKg(s);
            const setCount = s.exercises.reduce((acc, e) => acc + e.sets.filter((st) => st.is_completed).length, 0);
            return (
              <div key={s.id} className="rounded-card border border-borderSubtle bg-surface p-4">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : s.id)}
                  className="flex w-full items-start justify-between gap-3 text-left"
                >
                  <div>
                    <p className="text-xs font-medium text-accent">{formatDateShort(s.workout_date)}</p>
                    <h2 className="mt-0.5 text-base font-semibold text-textPrimary">{s.name}</h2>
                    <p className="mt-1 tabular-nums text-xs text-textSecondary">
                      {formatDuration(s.duration_seconds)} • {setCount} sets • {displayWeight(volKg, unit)} {unit}
                    </p>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="mt-1 h-4 w-4 text-textSecondary" />
                  ) : (
                    <ChevronDown className="mt-1 h-4 w-4 text-textSecondary" />
                  )}
                </button>

                {isOpen && (
                  <div className="mt-3 border-t border-borderSubtle pt-3">
                    <div className="space-y-2.5">
                      {s.exercises.map((we) => {
                        const done = we.sets.filter((st) => st.is_completed);
                        if (done.length === 0) return null;
                        return (
                          <div key={we.id}>
                            <p className="text-xs font-semibold text-textPrimary">{we.exercise_name_snapshot}</p>
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {done.map((st) => (
                                <span
                                  key={st.id}
                                  className="tabular-nums rounded bg-elevated px-2 py-0.5 text-[11px] text-textSecondary"
                                >
                                  {st.weight_kg !== null ? `${displayWeight(st.weight_kg, unit)}${unit} × ` : ''}
                                  {st.reps ?? `${st.duration_seconds ?? 0}s`}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleRepeat(s)}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent/15 text-xs font-semibold text-accent"
                      >
                        <Repeat className="h-3.5 w-3.5" /> Repeat Workout
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(s)}
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-danger/30 bg-danger/10 px-4 text-xs font-medium text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
