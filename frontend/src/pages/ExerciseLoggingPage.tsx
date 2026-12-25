import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  FileEdit,
  Flame,
  Maximize2,
  MoreHorizontal,
  Plus,
  SkipForward,
  Timer,
  TrendingUp,
} from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useTimerStore } from '../stores/timerStore';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { SetType, WorkoutExercise, WorkoutSession, WorkoutSet } from '../types';
import { displayWeight, formatDateShort, formatDuration, fromKg, toKg } from '../utils/format';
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

  const previousInfo = useMemo<{ date: string; we: WorkoutExercise } | null>(() => {
    if (!exercise) return null;
    for (const s of sessions) {
      if (s.status !== 'completed' || s.id === session?.id) continue;
      const match = s.exercises.find(
        (we) => we.exercise_id === exercise.exercise_id && we.sets.some((st) => st.is_completed)
      );
      if (match) return { date: s.workout_date, we: match };
    }
    return null;
  }, [sessions, exercise?.exercise_id, session?.id]);

  const [timerDisplay, setTimerDisplay] = useState(0);
  const [showNote, setShowNote] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const update = () => setTimerDisplay(timer.getRemainingSeconds());
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [timer.isRunning, timer.isPaused, timer.endsAtMs, timer.remainingWhenPausedMs]);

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

  const prevWorkingSets = previousInfo?.we.sets.filter((s) => s.is_completed) || [];
  const lastTopSet = prevWorkingSets[0];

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
        completedSetLabel: `Set ${st.set_number} of ${exercise.sets.length} done`,
        nextSetLabel: nextPending
          ? `Next: Set ${nextPending.set_number} of ${exercise.sets.length}`
          : 'All sets complete',
        previousLabel:
          lastTopSet && lastTopSet.weight_kg !== null
            ? `Previous: ${displayWeight(lastTopSet.weight_kg, unit)} ${unit} × ${lastTopSet.reps ?? 0} reps`
            : '',
        expand: true,
      });
    }
  };

  const addSet = (type: SetType = 'working') => {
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

  const copyPreviousAll = () => {
    if (prevWorkingSets.length === 0) return;
    updateExercise((ex) => ({
      ...ex,
      sets: ex.sets.map((st, idx) => {
        const ps = prevWorkingSets[idx];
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

  const handleOpenRestTimer = () => {
    if (timer.isRunning) {
      timer.setExpanded(true);
    } else {
      timer.start({
        seconds: exercise.rest_seconds || user?.preferences?.default_rest_seconds || 90,
        exerciseName: exercise.exercise_name_snapshot,
        expand: true,
      });
    }
  };

  const tracking = exercise.tracking_type_snapshot;
  const showsWeight = ['weight_reps', 'weighted_bodyweight', 'assisted_reps', 'weight_duration', 'weight_distance'].includes(tracking);
  const showsReps = ['weight_reps', 'bodyweight_reps', 'weighted_bodyweight', 'assisted_reps', 'reps_duration'].includes(tracking);
  const showsDuration = ['duration', 'weight_duration', 'distance_duration', 'reps_duration'].includes(tracking);
  const showsDistance = ['distance_duration', 'weight_distance', 'distance'].includes(tracking);
  const overload = getOverloadSuggestion(exercise, previousInfo?.we || null);
  const firstPendingId = exercise.sets.find((s) => !s.is_completed)?.id;

  return (
    <div className="mx-auto min-h-[100dvh] max-w-lg bg-bg px-4 pb-28 safe-top">
      {/* Header */}
      <div className="relative flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate(`/workout/${session.id}`)}
          aria-label="Back to workout"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <p className="text-sm font-medium text-textSecondary">
          Exercise {exIndex + 1} of {session.exercises.length}
        </p>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Exercise options"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-12 z-20 w-48 overflow-hidden rounded-xl border border-borderSubtle bg-elevated py-1 shadow-xl">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                navigate(`/progress?exerciseId=${exercise.exercise_id}`);
              }}
              className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-textPrimary hover:bg-surface"
            >
              <TrendingUp className="h-4 w-4 text-accent" /> View Progress
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                updateExercise((ex) => ({ ...ex, is_skipped: true }));
                navigate(`/workout/${session.id}`);
              }}
              className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-textSecondary hover:bg-surface"
            >
              <SkipForward className="h-4 w-4" /> Skip Exercise
            </button>
          </div>
        )}
      </div>

      {/* Compact Rest Timer Bar */}
      <button
        type="button"
        onClick={handleOpenRestTimer}
        className="mt-4 flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-accent/60 bg-surface px-4 transition hover:bg-elevated"
      >
        <div className="flex items-center gap-2.5">
          <Timer className="h-4 w-4 text-accent" />
          <span className="text-sm font-semibold text-textPrimary">Rest Timer</span>
        </div>
        <div className="flex items-center gap-2 text-accent">
          <span className="tabular-nums text-[15px] font-bold">
            {timer.isRunning
              ? formatDuration(timerDisplay)
              : formatDuration(exercise.rest_seconds || user?.preferences?.default_rest_seconds || 90)}
          </span>
          <Maximize2 className="h-4 w-4" />
        </div>
      </button>

      {/* Title */}
      <div className="mt-5">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-textPrimary">
          {exercise.exercise_name_snapshot}
        </h1>
        <p className="mt-1 text-sm capitalize text-textSecondary">
          {exercise.primary_muscle_snapshot.replace(/_/g, ' ')} · {exercise.equipment_snapshot.replace(/_/g, ' ')}
        </p>
        <p className="mt-0.5 text-xs text-textSecondary">
          {exercise.target_sets} sets × {exercise.target_min_reps ?? 8}–{exercise.target_max_reps ?? 12} reps
          {exercise.weight_convention_snapshot === 'per_hand' ? ' · Weight per dumbbell' : ''}
        </p>
      </div>

      {/* Last Workout Card */}
      {previousInfo && prevWorkingSets.length > 0 && (
        <div className="mt-4 rounded-card border border-borderSubtle bg-surface p-3.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-textPrimary">
              Last workout · {formatDateShort(previousInfo.date)}
            </p>
            <button
              type="button"
              onClick={() => navigate(`/progress?exerciseId=${exercise.exercise_id}`)}
              className="text-xs font-semibold text-accent"
            >
              View History
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-sm tabular-nums text-textSecondary">
            {prevWorkingSets.slice(0, 4).map((ps, i) => (
              <span key={i}>
                {ps.weight_kg !== null ? `${displayWeight(ps.weight_kg, unit)} ${unit} × ` : ''}
                {ps.reps ?? `${ps.duration_seconds ?? 0}s`}
              </span>
            ))}
          </div>
          {overload.message && (
            <div className="mt-2.5 flex items-center gap-1.5 border-t border-borderSubtle pt-2.5 text-xs text-textSecondary">
              <TrendingUp className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className={overload.status === 'ready_to_increase' ? 'text-accent font-medium' : ''}>
                {overload.message}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Clean SET Logging Table */}
      <div className="mt-4 overflow-hidden rounded-card border border-borderSubtle bg-surface">
        <div className="grid grid-cols-[24px_44px_1fr_1fr_44px] items-center gap-1.5 border-b border-borderSubtle px-2.5 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-textSecondary">
          <span className="text-center">Set</span>
          <span className="text-center">Prev</span>
          <span className="text-center">
            {showsWeight ? unit.toUpperCase() : showsDuration ? 'SEC' : 'M'}
          </span>
          <span className="text-center">{showsReps ? 'REPS' : showsDistance ? 'M' : '—'}</span>
          <span className="text-center">Done</span>
        </div>

        <div className="divide-y divide-borderSubtle">
          {exercise.sets.map((st, idx) => {
            const prevSet = prevWorkingSets[idx];
            const isNext = st.id === firstPendingId;
            const displayW = st.weight_kg !== null ? fromKg(st.weight_kg, unit) : '';
            const stepKg = exercise.weight_increment_kg || 2.5;
            return (
              <div
                key={st.id}
                className={`grid grid-cols-[24px_44px_1fr_1fr_44px] items-center gap-1.5 px-2.5 py-2.5 transition ${
                  st.is_completed ? 'bg-accent/10' : ''
                }`}
              >
                <span
                  className={`text-center text-sm font-bold tabular-nums ${
                    st.is_completed
                      ? 'text-accent'
                      : st.set_type === 'warmup'
                      ? 'text-amber-400'
                      : 'text-textPrimary'
                  }`}
                >
                  {st.set_type === 'warmup' ? 'W' : st.set_type === 'drop' ? 'D' : st.set_type === 'failure' ? 'F' : st.set_number}
                </span>

                <span className="truncate text-center text-[11px] tabular-nums text-textSecondary">
                  {prevSet
                    ? `${prevSet.weight_kg !== null ? `${displayWeight(prevSet.weight_kg, unit)}×` : ''}${prevSet.reps ?? `${prevSet.duration_seconds ?? 0}s`}`
                    : '—'}
                </span>

                {showsWeight ? (
                  <div
                    className={`flex h-11 items-center overflow-hidden rounded-xl border bg-elevated ${
                      isNext ? 'border-accent' : 'border-borderSubtle'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.weight_kg ?? 0;
                        updateSet(st.id, {
                          weight_kg: Math.max(0, Math.round((cur - stepKg) * 100) / 100),
                        });
                      }}
                      aria-label="Decrease weight"
                      className="flex h-full w-7 shrink-0 items-center justify-center text-sm font-bold text-textSecondary active:bg-surface active:text-textPrimary"
                    >
                      −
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
                      className="h-full w-full min-w-0 bg-transparent text-center tabular-nums text-[15px] font-bold text-textPrimary outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.weight_kg ?? 0;
                        updateSet(st.id, {
                          weight_kg: Math.round((cur + stepKg) * 100) / 100,
                        });
                      }}
                      aria-label="Increase weight"
                      className="flex h-full w-7 shrink-0 items-center justify-center text-sm font-bold text-textSecondary active:bg-surface active:text-textPrimary"
                    >
                      +
                    </button>
                  </div>
                ) : showsDuration ? (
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
                    className={`h-11 w-full rounded-xl border bg-elevated text-center tabular-nums text-base font-bold text-textPrimary outline-none ${
                      isNext ? 'border-accent' : 'border-borderSubtle'
                    } focus:border-accent`}
                  />
                ) : (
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
                    className={`h-11 w-full rounded-xl border bg-elevated text-center tabular-nums text-base font-bold text-textPrimary outline-none ${
                      isNext ? 'border-accent' : 'border-borderSubtle'
                    } focus:border-accent`}
                  />
                )}

                {showsReps ? (
                  <div
                    className={`flex h-11 items-center overflow-hidden rounded-xl border bg-elevated ${
                      isNext ? 'border-accent' : 'border-borderSubtle'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.reps ?? 0;
                        updateSet(st.id, { reps: Math.max(0, cur - 1) });
                      }}
                      aria-label="Decrease reps"
                      className="flex h-full w-7 shrink-0 items-center justify-center text-sm font-bold text-textSecondary active:bg-surface active:text-textPrimary"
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
                      className="h-full w-full min-w-0 bg-transparent text-center tabular-nums text-[15px] font-bold text-textPrimary outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const cur = st.reps ?? 0;
                        updateSet(st.id, { reps: cur + 1 });
                      }}
                      aria-label="Increase reps"
                      className="flex h-full w-7 shrink-0 items-center justify-center text-sm font-bold text-textSecondary active:bg-surface active:text-textPrimary"
                    >
                      +
                    </button>
                  </div>
                ) : showsDistance ? (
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
                    className="h-11 w-full rounded-xl border border-borderSubtle bg-elevated text-center tabular-nums text-base font-bold text-textPrimary outline-none focus:border-accent"
                  />
                ) : (
                  <span className="text-center text-xs text-textSecondary">—</span>
                )}

                <button
                  type="button"
                  onClick={() => toggleSetComplete(st)}
                  aria-label={st.is_completed ? 'Undo set' : 'Complete set'}
                  className={`mx-auto flex h-11 w-11 items-center justify-center rounded-xl transition ${
                    st.is_completed
                      ? 'bg-accent text-bg'
                      : 'border border-borderSubtle bg-elevated text-textSecondary'
                  }`}
                >
                  <Check className="h-5 w-5" strokeWidth={2.5} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2x2 Quick Actions */}
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => addSet('working')}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-surface text-xs font-semibold text-textPrimary hover:bg-elevated"
        >
          <Plus className="h-4 w-4 text-accent" /> Add Set
        </button>
        <button
          type="button"
          onClick={() => addSet('warmup')}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-surface text-xs font-semibold text-textPrimary hover:bg-elevated"
        >
          <Flame className="h-4 w-4 text-textSecondary" /> Add Warm-up
        </button>
        <button
          type="button"
          onClick={copyPreviousAll}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-surface text-xs font-semibold text-textPrimary hover:bg-elevated"
        >
          <Copy className="h-4 w-4 text-textSecondary" /> Copy Previous
        </button>
        <button
          type="button"
          onClick={() => setShowNote((v) => !v)}
          className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-borderSubtle bg-surface text-xs font-semibold text-textPrimary hover:bg-elevated"
        >
          <FileEdit className="h-4 w-4 text-textSecondary" /> Add Note
        </button>
      </div>

      {(showNote || exercise.notes) && (
        <div className="mt-3">
          <textarea
            rows={2}
            value={exercise.notes}
            onChange={(e) => updateExercise((ex) => ({ ...ex, notes: e.target.value }))}
            placeholder="Seat setting, cues, grip width…"
            className="w-full rounded-xl border border-borderSubtle bg-surface px-3.5 py-2.5 text-sm text-textPrimary outline-none focus:border-accent"
          />
        </div>
      )}

      {/* Fixed Complete Exercise Button */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-borderSubtle bg-bg/95 px-4 pt-3 backdrop-blur-md safe-bottom-bar">
        <div className="mx-auto max-w-lg">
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
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-bg transition hover:brightness-105"
          >
            <CheckCircle2 className="h-5 w-5" />
            {nextExercise ? 'Complete Exercise' : 'Finish Last Exercise'}
          </button>
        </div>
      </div>
    </div>
  );
}
