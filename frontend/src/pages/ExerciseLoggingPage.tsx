import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Minus,
  Plus,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useTimerStore } from '../stores/timerStore';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { SetType, WorkoutExercise, WorkoutSession, WorkoutSet } from '../types';
import { displayWeight, fromKg, toKg } from '../utils/format';
import { getOverloadSuggestion } from '../utils/progression';

export function ExerciseLoggingPage() {
  const { sessionId, workoutExerciseId } = useParams<{
    sessionId: string;
    workoutExerciseId: string;
  }>();
  const navigate = useNavigate();
  const { user, sessions, upsertSessionLocal, setSyncState } = useAppStore();
  const timer = useTimerStore();
  const unit = user?.preferences?.unit_system || 'kg';

  const session = useMemo(
    () => sessions.find((s) => s.id === sessionId) || null,
    [sessions, sessionId]
  );

  const exIndex = useMemo(
    () => (session ? session.exercises.findIndex((e) => e.id === workoutExerciseId) : -1),
    [session, workoutExerciseId]
  );
  const exercise = session && exIndex >= 0 ? session.exercises[exIndex] : null;
  const nextExercise =
    session && exIndex >= 0 && exIndex + 1 < session.exercises.length
      ? session.exercises[exIndex + 1]
      : null;

  const previous = useMemo<WorkoutExercise | null>(() => {
    if (!exercise) return null;
    for (const s of sessions) {
      if (s.status !== 'completed' || s.id === session?.id) continue;
      const match = s.exercises.find(
        (we) => we.exercise_id === exercise.exercise_id && we.sets.some((st) => st.is_completed)
      );
      if (match) return match;
    }
    return null;
  }, [sessions, exercise?.exercise_id, session?.id]);

  const [newSetType, setNewSetType] = useState<SetType>('working');

  const persist = async (nextSession: WorkoutSession) => {
    if (!user) return;
    const stamped = { ...nextSession, updated_at: new Date().toISOString() };
    upsertSessionLocal(stamped);
    await db.sessions.put({
      key: scopedKey(user.id, stamped.id),
      user_id: user.id,
      id: stamped.id,
      data: stamped,
      updated_at: stamped.updated_at,
    });
    await enqueueSyncOperation(
      user.id,
      'workout_session',
      stamped.id,
      'upsert',
      stamped.version,
      stamped as unknown as Record<string, unknown>
    );
    if (navigator.onLine) {
      runSyncCycle(user.id, (st, info) => setSyncState(st, info));
    } else {
      setSyncState('offline');
    }
  };

  if (!session || !exercise) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-bg px-6 text-center">
        <p className="text-sm text-textSecondary">Exercise not found.</p>
        <button
          type="button"
          onClick={() => navigate(`/workout/${sessionId || ''}`)}
          className="mt-4 min-h-[44px] rounded-xl bg-accent px-5 text-sm font-semibold text-bg"
        >
          Back to Workout
        </button>
      </div>
    );
  }

  const updateExercise = (updater: (ex: WorkoutExercise) => WorkoutExercise) => {
    const nextExercises = session.exercises.map((item) =>
      item.id === exercise.id ? updater(item) : item
    );
    persist({ ...session, exercises: nextExercises });
  };

  const updateSet = (setId: string, patch: Partial<WorkoutSet>) => {
    updateExercise((ex) => ({
      ...ex,
      sets: ex.sets.map((st) => (st.id === setId ? { ...st, ...patch } : st)),
    }));
  };

  const toggleSetComplete = (st: WorkoutSet) => {
    const nextDone = !st.is_completed;
    updateSet(st.id, {
      is_completed: nextDone,
      completed_at: nextDone ? new Date().toISOString() : null,
    });

    if (nextDone && user?.preferences?.auto_start_timer !== false) {
      const nextPending = exercise.sets.find((s) => s.id !== st.id && !s.is_completed);
      timer.start({
        seconds: exercise.rest_seconds || user?.preferences?.default_rest_seconds || 90,
        exerciseName: exercise.exercise_name_snapshot,
        completedSetLabel: `Set ${st.set_number} done`,
        nextSetLabel: nextPending ? `Up next: Set ${nextPending.set_number}` : 'All sets done',
        expand: Boolean(user?.preferences?.auto_expand_timer),
      });
    }
  };

  const addSet = (type: SetType = newSetType) => {
    const last = exercise.sets[exercise.sets.length - 1];
    const newSet: WorkoutSet = {
      id: crypto.randomUUID(),
      set_number: exercise.sets.length + 1,
      set_type: type,
      weight_kg: last?.weight_kg ?? null,
      reps: last?.reps ?? null,
      duration_seconds: last?.duration_seconds ?? null,
      distance_meters: last?.distance_meters ?? null,
      is_completed: false,
    };
    updateExercise((ex) => ({ ...ex, sets: [...ex.sets, newSet] }));
  };

  const deleteSet = (setId: string) => {
    updateExercise((ex) => ({
      ...ex,
      sets: ex.sets
        .filter((s) => s.id !== setId)
        .map((s, idx) => ({ ...s, set_number: idx + 1 })),
    }));
  };

  const copyPreviousAll = () => {
    if (!previous) return;
    const prevSets = previous.sets.filter((s) => s.is_completed && s.set_type === 'working');
    if (prevSets.length === 0) return;
    updateExercise((ex) => ({
      ...ex,
      sets: ex.sets.map((st, idx) => {
        const ps = prevSets[idx];
        if (!ps || st.is_completed) return st;
        return {
          ...st,
          weight_kg: ps.weight_kg,
          reps: ps.reps,
          duration_seconds: ps.duration_seconds,
          distance_meters: ps.distance_meters,
        };
      }),
    }));
  };

  const tracking = exercise.tracking_type_snapshot;
  const showsWeight = ['weight_reps', 'weighted_bodyweight', 'assisted_reps', 'weight_duration', 'weight_distance'].includes(tracking);
  const showsReps = ['weight_reps', 'bodyweight_reps', 'weighted_bodyweight', 'assisted_reps', 'reps_duration'].includes(tracking);
  const showsDuration = ['duration', 'weight_duration', 'distance_duration', 'reps_duration'].includes(tracking);
  const showsDistance = ['distance_duration', 'weight_distance', 'distance'].includes(tracking);

  const overload = getOverloadSuggestion(exercise, previous);
  const prevWorkingSets = previous?.sets.filter((s) => s.is_completed) || [];
  const stepKg = exercise.weight_increment_kg || 2.5;

  return (
    <div className="mx-auto min-h-[100dvh] max-w-lg bg-bg px-4 pb-28 safe-top-lg safe-bottom">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate(`/workout/${session.id}`)}
          aria-label="Back to workout"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <h1 className="truncate text-base font-bold text-textPrimary">{exercise.exercise_name_snapshot}</h1>
          <p className="text-xs capitalize text-textSecondary">
            {exercise.primary_muscle_snapshot.replace(/_/g, ' ')} • {exercise.equipment_snapshot.replace(/_/g, ' ')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate(`/progress?exerciseId=${exercise.exercise_id}`)}
          aria-label="View exercise progress"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-accent"
        >
          <TrendingUp className="h-5 w-5" />
        </button>
      </div>

      {/* Target & Previous */}
      <div className="mt-4 rounded-card border border-borderSubtle bg-surface p-3.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-textPrimary">
            Target: {exercise.target_sets} sets × {exercise.target_min_reps ?? 8}–{exercise.target_max_reps ?? 12} reps
          </span>
          <span className="text-textSecondary">Rest {exercise.rest_seconds}s</span>
        </div>

        {prevWorkingSets.length > 0 && (
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-borderSubtle pt-2.5">
            <div className="flex flex-wrap gap-1.5 text-[11px] text-textSecondary">
              <span className="font-medium text-textPrimary">Prev:</span>
              {prevWorkingSets.slice(0, 4).map((ps, i) => (
                <span key={i} className="tabular-nums rounded bg-elevated px-1.5 py-0.5">
                  {ps.weight_kg !== null ? `${displayWeight(ps.weight_kg, unit)}${unit} × ` : ''}
                  {ps.reps ?? ps.duration_seconds ?? 0}
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={copyPreviousAll}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-borderSubtle bg-elevated px-2 py-1 text-[11px] font-medium text-accent"
            >
              <Copy className="h-3 w-3" /> Copy
            </button>
          </div>
        )}
      </div>

      {/* Overload Assistant Banner */}
      {overload.message && (
        <div
          className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            overload.status === 'ready_to_increase'
              ? 'border-accent/50 bg-accent/10 text-accent'
              : 'border-borderSubtle bg-surface text-textSecondary'
          }`}
        >
          {overload.message}
        </div>
      )}

      {/* Set Logging Table */}
      <div className="mt-4 space-y-2.5">
        {exercise.sets.map((st, idx) => {
          const prevSet = prevWorkingSets[idx];
          const displayW = st.weight_kg !== null ? fromKg(st.weight_kg, unit) : '';
          return (
            <div
              key={st.id}
              className={`rounded-card border p-3 transition ${
                st.is_completed
                  ? 'border-accent/45 bg-accent/5'
                  : 'border-borderSubtle bg-surface'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold tabular-nums ${
                      st.set_type === 'warmup'
                        ? 'bg-amber-400/15 text-amber-400'
                        : st.set_type === 'drop'
                        ? 'bg-sky-400/15 text-sky-400'
                        : st.set_type === 'failure'
                        ? 'bg-danger/15 text-danger'
                        : 'bg-elevated text-textPrimary'
                    }`}
                  >
                    {st.set_type === 'warmup' ? 'W' : st.set_type === 'drop' ? 'D' : st.set_type === 'failure' ? 'F' : st.set_number}
                  </span>
                  <span className="text-[11px] text-textSecondary">
                    {prevSet
                      ? `Prev: ${prevSet.weight_kg !== null ? `${displayWeight(prevSet.weight_kg, unit)} × ` : ''}${prevSet.reps ?? 0}`
                      : st.set_type}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => deleteSet(st.id)}
                    aria-label="Delete set"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-textSecondary hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSetComplete(st)}
                    aria-label={st.is_completed ? 'Undo set' : 'Complete set'}
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                      st.is_completed
                        ? 'border-accent bg-accent text-bg'
                        : 'border-borderSubtle bg-elevated text-textSecondary'
                    }`}
                  >
                    <Check className="h-5 w-5" strokeWidth={2.5} />
                  </button>
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                {showsWeight && (
                  <div>
                    <label className="mb-1 block text-[10px] uppercase tracking-wider text-textSecondary">
                      {tracking === 'assisted_reps' ? `Assist (${unit})` : `Weight (${unit})`}
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateSet(st.id, { weight_kg: Math.max(0, (st.weight_kg ?? 0) - stepKg) })}
                        className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-textPrimary"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="number"
                        step="0.5"
                        inputMode="decimal"
                        value={displayW ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateSet(st.id, {
                            weight_kg: raw === '' ? null : toKg(Number(raw), unit),
                          });
                        }}
                        placeholder="0"
                        className="h-11 w-full rounded-lg border border-borderSubtle bg-elevated px-2 text-center tabular-nums text-base font-bold text-textPrimary outline-none focus:border-accent"
                      />
                      <button
                        type="button"
                        onClick={() => updateSet(st.id, { weight_kg: (st.weight_kg ?? 0) + stepKg })}
                        className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-textPrimary"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {showsReps && (
                  <div>
                    <label className="mb-1 block text-[10px] uppercase tracking-wider text-textSecondary">Reps</label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateSet(st.id, { reps: Math.max(0, (st.reps ?? 0) - 1) })}
                        className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-textPrimary"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        value={st.reps ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          updateSet(st.id, { reps: raw === '' ? null : Math.max(0, Math.round(Number(raw))) });
                        }}
                        placeholder="0"
                        className="h-11 w-full rounded-lg border border-borderSubtle bg-elevated px-2 text-center tabular-nums text-base font-bold text-textPrimary outline-none focus:border-accent"
                      />
                      <button
                        type="button"
                        onClick={() => updateSet(st.id, { reps: (st.reps ?? 0) + 1 })}
                        className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-textPrimary"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {showsDuration && (
                  <div>
                    <label className="mb-1 block text-[10px] uppercase tracking-wider text-textSecondary">
                      Duration (sec)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={st.duration_seconds ?? ''}
                      onChange={(e) =>
                        updateSet(st.id, {
                          duration_seconds: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="60"
                      className="h-11 w-full rounded-lg border border-borderSubtle bg-elevated px-2 text-center tabular-nums text-base font-bold text-textPrimary outline-none focus:border-accent"
                    />
                  </div>
                )}

                {showsDistance && (
                  <div>
                    <label className="mb-1 block text-[10px] uppercase tracking-wider text-textSecondary">
                      Distance (m)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={st.distance_meters ?? ''}
                      onChange={(e) =>
                        updateSet(st.id, {
                          distance_meters: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="100"
                      className="h-11 w-full rounded-lg border border-borderSubtle bg-elevated px-2 text-center tabular-nums text-base font-bold text-textPrimary outline-none focus:border-accent"
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Set Controls */}
      <div className="mt-4 flex gap-2">
        <select
          value={newSetType}
          onChange={(e) => setNewSetType(e.target.value as SetType)}
          className="min-h-[44px] rounded-xl border border-borderSubtle bg-surface px-3 text-xs font-medium text-textPrimary"
        >
          <option value="working">Working Set</option>
          <option value="warmup">Warm-up</option>
          <option value="drop">Drop Set</option>
          <option value="failure">Failure Set</option>
        </select>
        <button
          type="button"
          onClick={() => addSet(newSetType)}
          className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-surface text-sm font-medium text-accent"
        >
          <Plus className="h-4 w-4" /> Add Set
        </button>
      </div>

      {/* Notes */}
      <div className="mt-4">
        <label className="mb-1 block text-xs text-textSecondary">Exercise Notes</label>
        <textarea
          rows={2}
          value={exercise.notes}
          onChange={(e) => updateExercise((ex) => ({ ...ex, notes: e.target.value }))}
          placeholder="Seat setting, grip width, cues…"
          className="w-full rounded-card border border-borderSubtle bg-surface px-3 py-2 text-sm text-textPrimary outline-none focus:border-accent"
        />
      </div>

      {/* Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-borderSubtle bg-surface/95 px-4 pt-4 backdrop-blur-md safe-bottom-bar">
        <div className="mx-auto flex max-w-lg gap-3">
          <button
            type="button"
            onClick={() => {
              updateExercise((ex) => ({ ...ex, is_completed: true }));
              if (nextExercise) {
                navigate(`/workout/${session.id}/exercise/${nextExercise.id}`);
              } else {
                navigate(`/workout/${session.id}`);
              }
            }}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent font-bold text-bg"
          >
            {nextExercise ? (
              <>
                Complete & Next <ArrowRight className="h-4 w-4" />
              </>
            ) : (
              <>
                Complete Exercise <Check className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
