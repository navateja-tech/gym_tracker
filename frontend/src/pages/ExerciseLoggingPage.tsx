import { useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Copy, Plus, Timer, Trash2, TrendingUp } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useTimerStore } from '../stores/timerStore';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { WorkoutExercise, WorkoutSession, WorkoutSet } from '../types';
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

  const previousInfo = useMemo<{ date: string; we: WorkoutExercise } | null>(() => {
    if (!exercise) return null;
    const todayMs = new Date(`${session?.workout_date || new Date().toISOString().slice(0, 10)}T00:00:00`).getTime();
    let fallback: { date: string; we: WorkoutExercise } | null = null;
    for (const s of sessions) {
      if (s.status !== 'completed' || s.id === session?.id) continue;
      const match = s.exercises.find(
        (we) => we.exercise_id === exercise.exercise_id && we.sets.some((st) => st.is_completed)
      );
      if (!match) continue;
      if (!fallback) fallback = { date: s.workout_date, we: match };
      const diffDays = (todayMs - new Date(`${s.workout_date}T00:00:00`).getTime()) / 86400000;
      // Prefer a matching session from roughly the previous week when available
      if (diffDays >= 4) return { date: s.workout_date, we: match };
    }
    return fallback;
  }, [sessions, exercise?.exercise_id, session?.id, session?.workout_date]);

  // Debounced IndexedDB + background sync so rapid +/- taps & typing stay 60fps instant
  const pendingSessionRef = useRef<WorkoutSession | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const syncTimerRef = useRef<number | null>(null);

  const flushToDbAndSync = async (immediateSync = false) => {
    const latest = pendingSessionRef.current;
    if (!latest || !user) return;
    pendingSessionRef.current = null;
    try {
      await db.sessions.put({
        key: scopedKey(user.id, latest.id),
        user_id: user.id,
        id: latest.id,
        data: latest,
        updated_at: latest.updated_at,
      });
      await enqueueSyncOperation(
        user.id,
        'workout_session',
        latest.id,
        'upsert',
        latest.version,
        latest as unknown as Record<string, unknown>
      );
      if (immediateSync) {
        if (navigator.onLine) {
          runSyncCycle(user.id, (st, info) => setSyncState(st, info));
        } else {
          setSyncState('offline');
        }
      } else {
        if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = window.setTimeout(() => {
          if (navigator.onLine) {
            runSyncCycle(user.id, (st, info) => setSyncState(st, info));
          } else {
            setSyncState('offline');
          }
        }, 2500);
      }
    } catch {
      // keep local in-memory state intact
    }
  };

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      if (pendingSessionRef.current) {
        flushToDbAndSync(true);
      }
    };
  }, []);

  const persist = (nextSession: WorkoutSession, immediate = false) => {
    if (!user) return;
    const stamped = { ...nextSession, updated_at: new Date().toISOString() };
    // Instant in-memory state update (0ms lag)
    upsertSessionLocal(stamped);
    pendingSessionRef.current = stamped;

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    if (immediate) {
      flushToDbAndSync(true);
    } else {
      saveTimerRef.current = window.setTimeout(() => flushToDbAndSync(false), 300);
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

  const updateExercise = (updater: (ex: WorkoutExercise) => WorkoutExercise, immediate = false) => {
    const nextExercises = session.exercises.map((item) =>
      item.id === exercise.id ? updater(item) : item
    );
    persist({ ...session, exercises: nextExercises }, immediate);
  };

  const updateSet = (setId: string, patch: Partial<WorkoutSet>, immediate = false) => {
    updateExercise(
      (ex) => ({
        ...ex,
        sets: ex.sets.map((st) => (st.id === setId ? { ...st, ...patch } : st)),
      }),
      immediate
    );
  };

  const prevWorkingSets = previousInfo?.we.sets.filter((s) => s.is_completed) || [];
  const lastTopSet = prevWorkingSets[0];
  const restSeconds = exercise.rest_seconds || user?.preferences?.default_rest_seconds || 90;

  const toggleSetComplete = (st: WorkoutSet) => {
    const nextDone = !st.is_completed;
    updateSet(
      st.id,
      {
        is_completed: nextDone,
        completed_at: nextDone ? new Date().toISOString() : null,
      },
      true
    );

    if (nextDone && user?.preferences?.auto_start_timer !== false) {
      const nextPending = exercise.sets.find((s) => s.id !== st.id && !s.is_completed);
      timer.start({
        seconds: restSeconds,
        exerciseName: exercise.exercise_name_snapshot,
        completedSetLabel: `Set ${st.set_number} of ${exercise.sets.length} done`,
        nextSetLabel: nextPending ? `Next: Set ${nextPending.set_number}` : 'All sets complete',
        previousLabel:
          lastTopSet && lastTopSet.weight_kg !== null
            ? `Previous: ${displayWeight(lastTopSet.weight_kg, unit)} ${unit} × ${lastTopSet.reps ?? 0} reps`
            : '',
        expand: true,
      });
    }
  };

  const addSet = () => {
    const last = exercise.sets[exercise.sets.length - 1];
    const newSet: WorkoutSet = {
      id: crypto.randomUUID(),
      set_number: exercise.sets.length + 1,
      set_type: 'working',
      weight_kg: last?.weight_kg ?? null,
      reps: last?.reps ?? null,
      duration_seconds: last?.duration_seconds ?? null,
      distance_meters: last?.distance_meters ?? null,
      is_completed: false,
    };
    updateExercise((ex) => ({ ...ex, sets: [...ex.sets, newSet] }), true);
  };

  const removeSet = (setId: string) => {
    if (exercise.sets.length <= 1) return;
    updateExercise(
      (ex) => ({
        ...ex,
        sets: ex.sets
          .filter((s) => s.id !== setId)
          .map((s, idx) => ({ ...s, set_number: idx + 1 })),
      }),
      true
    );
  };

  const fillSetFromPrev = (setId: string, prevSet: WorkoutSet) => {
    updateSet(
      setId,
      {
        weight_kg: prevSet.weight_kg,
        reps: prevSet.reps,
        duration_seconds: prevSet.duration_seconds,
        distance_meters: prevSet.distance_meters,
      },
      true
    );
  };

  const fillAllFromPrev = () => {
    if (prevWorkingSets.length === 0) return;
    updateExercise(
      (ex) => ({
        ...ex,
        sets: ex.sets.map((st, idx) => {
          const ps = prevWorkingSets[idx] || prevWorkingSets[prevWorkingSets.length - 1];
          if (!ps || st.is_completed) return st;
          return {
            ...st,
            weight_kg: ps.weight_kg,
            reps: ps.reps,
            duration_seconds: ps.duration_seconds,
            distance_meters: ps.distance_meters,
          };
        }),
      }),
      true
    );
  };

  const handleOpenRestTimer = () => {
    if (timer.isRunning) {
      timer.setExpanded(true);
    } else {
      const nextPending = exercise.sets.find((s) => !s.is_completed);
      timer.start({
        seconds: restSeconds,
        exerciseName: exercise.exercise_name_snapshot,
        nextSetLabel: nextPending ? `Next: Set ${nextPending.set_number}` : '',
        expand: true,
      });
    }
  };

  const tracking = exercise.tracking_type_snapshot;
  const showsWeight = [
    'weight_reps',
    'weighted_bodyweight',
    'assisted_reps',
    'weight_duration',
    'weight_distance',
  ].includes(tracking);
  const showsReps = [
    'weight_reps',
    'bodyweight_reps',
    'weighted_bodyweight',
    'assisted_reps',
    'reps_duration',
  ].includes(tracking);
  const showsDuration = [
    'duration',
    'weight_duration',
    'distance_duration',
    'reps_duration',
  ].includes(tracking);
  const showsDistance = ['distance_duration', 'weight_distance', 'distance'].includes(tracking);
  const overload = getOverloadSuggestion(exercise, previousInfo?.we || null);
  const firstPendingId = exercise.sets.find((s) => !s.is_completed)?.id;
  const stepKg = exercise.weight_increment_kg || 2.5;

  return (
    <div className="mx-auto min-h-[100dvh] max-w-lg bg-bg px-4 pb-12 safe-top safe-bottom-bar">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate(`/workout/${session.id}`)}
          aria-label="Back to workout"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary transition-transform active:scale-95"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <h1 className="truncate px-1 text-center text-[17px] font-bold text-textPrimary">
          {exercise.exercise_name_snapshot}
        </h1>

        <button
          type="button"
          onClick={handleOpenRestTimer}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-borderSubtle bg-surface px-3.5 text-sm font-semibold text-textPrimary transition-transform active:scale-95"
        >
          <Timer className="h-4 w-4 text-accent" />
          <span>Timer</span>
        </button>
      </div>

      {/* Subtle Overload Target Pill */}
      {overload.message && (
        <div
          className={`mt-4 inline-flex w-full items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium ${
            overload.status === 'ready_to_increase'
              ? 'border-accent/40 bg-accent/10 text-accent'
              : 'border-borderSubtle bg-surface text-textSecondary'
          }`}
        >
          <TrendingUp className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="truncate">{overload.message}</span>
        </div>
      )}

      {/* Spacious Set Cards */}
      <div className="mt-5 space-y-3.5">
        {exercise.sets.map((st, idx) => {
          const prevSet = prevWorkingSets[idx];
          const isActive = !st.is_completed && st.id === firstPendingId;
          const displayW = st.weight_kg !== null ? fromKg(st.weight_kg, unit) : '';
          return (
            <div
              key={st.id}
              className={`rounded-2xl border p-4 transition-colors ${
                st.is_completed
                  ? 'border-accent/50 bg-accent/5'
                  : isActive
                  ? 'border-electric bg-surface'
                  : 'border-borderSubtle bg-surface'
              }`}
            >
              {/* Card Top Row */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[15px] font-bold ${
                      st.is_completed
                        ? 'text-accent'
                        : isActive
                        ? 'text-electric'
                        : 'text-textSecondary'
                    }`}
                  >
                    {st.set_type === 'warmup'
                      ? `Warm-up ${st.set_number}`
                      : `Set ${st.set_number}`}
                  </span>
                  {isActive && (
                    <span className="rounded-full bg-electric/15 px-2.5 py-0.5 text-[11px] font-semibold text-electric">
                      Active
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {prevSet ? (
                    <button
                      type="button"
                      onClick={() => fillSetFromPrev(st.id, prevSet)}
                      title="Fill from previous session"
                      className="inline-flex items-center gap-1 rounded-full border border-borderSubtle bg-bg px-2.5 py-1 tabular-nums text-[12px] text-textSecondary transition active:scale-95 active:border-accent active:text-accent"
                    >
                      <Copy className="h-3 w-3" />
                      <span>
                        {prevSet.weight_kg !== null
                          ? `${displayWeight(prevSet.weight_kg, unit)} ${unit} × `
                          : ''}
                        {prevSet.reps ?? `${prevSet.duration_seconds ?? 0}s`}
                      </span>
                    </button>
                  ) : (
                    <span className="tabular-nums text-[13px] text-textSecondary">Prev: —</span>
                  )}

                  {exercise.sets.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSet(st.id)}
                      aria-label={`Remove set ${st.set_number}`}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-textSecondary/70 transition active:scale-90 active:bg-danger/10 active:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Stepper Controls + Large Checkmark */}
              <div className="mt-3.5 flex items-center gap-2">
                {showsWeight ? (
                  <div className="flex h-12 flex-1 items-center justify-between rounded-xl border border-borderSubtle bg-bg px-1">
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.weight_kg ?? 0;
                        updateSet(st.id, {
                          weight_kg: Math.max(0, Math.round((cur - stepKg) * 100) / 100),
                        });
                      }}
                      aria-label="Decrease weight"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-base font-bold text-textPrimary transition-transform active:scale-90"
                    >
                      −
                    </button>
                    <div className="flex min-w-0 items-baseline justify-center gap-0.5 px-1">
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
                        className="w-11 bg-transparent text-center tabular-nums text-[15px] font-bold text-textPrimary outline-none"
                      />
                      <span className="text-xs font-medium text-textSecondary">{unit}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.weight_kg ?? 0;
                        updateSet(st.id, {
                          weight_kg: Math.round((cur + stepKg) * 100) / 100,
                        });
                      }}
                      aria-label="Increase weight"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-base font-bold text-textPrimary transition-transform active:scale-90"
                    >
                      +
                    </button>
                  </div>
                ) : showsDuration ? (
                  <div className="flex h-12 flex-1 items-center justify-center rounded-xl border border-borderSubtle bg-bg px-2">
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
                      className="w-16 bg-transparent text-center tabular-nums text-[15px] font-bold text-textPrimary outline-none"
                    />
                    <span className="text-xs text-textSecondary">sec</span>
                  </div>
                ) : (
                  <div className="flex h-12 flex-1 items-center justify-center rounded-xl border border-borderSubtle bg-bg px-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={st.distance_meters ?? ''}
                      onChange={(e) =>
                        updateSet(st.id, {
                          distance_meters: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="0"
                      className="w-16 bg-transparent text-center tabular-nums text-[15px] font-bold text-textPrimary outline-none"
                    />
                    <span className="text-xs text-textSecondary">m</span>
                  </div>
                )}

                {showsReps ? (
                  <div className="flex h-12 flex-1 items-center justify-between rounded-xl border border-borderSubtle bg-bg px-1">
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.reps ?? 0;
                        updateSet(st.id, { reps: Math.max(0, cur - 1) });
                      }}
                      aria-label="Decrease reps"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-base font-bold text-textPrimary transition-transform active:scale-90"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={st.reps ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateSet(st.id, {
                          reps: raw === '' ? null : Math.max(0, Math.round(Number(raw))),
                        });
                      }}
                      placeholder="0"
                      className="w-10 bg-transparent text-center tabular-nums text-[15px] font-bold text-textPrimary outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.reps ?? 0;
                        updateSet(st.id, { reps: cur + 1 });
                      }}
                      aria-label="Increase reps"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-base font-bold text-textPrimary transition-transform active:scale-90"
                    >
                      +
                    </button>
                  </div>
                ) : showsDistance ? (
                  <div className="flex h-12 flex-1 items-center justify-center rounded-xl border border-borderSubtle bg-bg px-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={st.distance_meters ?? ''}
                      onChange={(e) =>
                        updateSet(st.id, {
                          distance_meters: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      placeholder="0"
                      className="w-16 bg-transparent text-center tabular-nums text-[15px] font-bold text-textPrimary outline-none"
                    />
                    <span className="text-xs text-textSecondary">m</span>
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={() => toggleSetComplete(st)}
                  aria-label={st.is_completed ? 'Undo set' : 'Complete set'}
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-transform active:scale-90 ${
                    st.is_completed
                      ? 'bg-accent text-bg'
                      : 'border border-borderSubtle bg-elevated text-textSecondary'
                  }`}
                >
                  <Check className="h-5 w-5" strokeWidth={3} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Fill All from Previous button */}
      {prevWorkingSets.length > 0 && (
        <button
          type="button"
          onClick={fillAllFromPrev}
          className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-borderSubtle bg-surface text-xs font-semibold text-electric transition-transform active:scale-[0.98]"
        >
          <Copy className="h-3.5 w-3.5" />
          <span>Fill All Sets from Previous ({previousInfo?.date})</span>
        </button>
      )}

      {/* Bottom Side-by-Side Action Buttons */}
      <div className="mt-5 grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={addSet}
          className="flex min-h-[52px] items-center justify-center gap-1.5 rounded-2xl border border-borderSubtle bg-surface text-[15px] font-bold text-textPrimary transition-transform active:scale-[0.98]"
        >
          <Plus className="h-4 w-4" strokeWidth={2.5} />
          <span>Add Set</span>
        </button>

        <button
          type="button"
          onClick={handleOpenRestTimer}
          className="flex min-h-[52px] items-center justify-center rounded-2xl bg-accent text-[15px] font-bold text-bg transition-transform active:scale-[0.98]"
        >
          Start Rest ({restSeconds}s)
        </button>
      </div>
    </div>
  );
}
