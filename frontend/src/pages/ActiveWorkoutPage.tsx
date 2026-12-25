import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Circle,
  Maximize2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  SkipForward,
  Timer,
  Trash2,
} from 'lucide-react';
import { ExercisePickerModal } from '../components/ExercisePickerModal';
import { useAppStore } from '../stores/appStore';
import { useTimerStore } from '../stores/timerStore';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { Exercise, WorkoutExercise, WorkoutSession } from '../types';
import { displayWeight, formatDuration } from '../utils/format';
import { calculateSessionVolumeKg } from '../utils/progression';

export function ActiveWorkoutPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { user, sessions, upsertSessionLocal, removeSessionLocal, setSyncState } = useAppStore();
  const timer = useTimerStore();
  const unit = user?.preferences?.unit_system || 'kg';

  const session = useMemo(
    () => sessions.find((s) => s.id === sessionId) || null,
    [sessions, sessionId]
  );

  const [elapsed, setElapsed] = useState(0);
  const [timerDisplay, setTimerDisplay] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [savingFinish, setSavingFinish] = useState(false);

  useEffect(() => {
    if (!session) return;
    const calc = () => {
      const start = new Date(session.started_at).getTime();
      const end =
        session.status === 'paused' && session.paused_at
          ? new Date(session.paused_at).getTime()
          : session.ended_at
          ? new Date(session.ended_at).getTime()
          : Date.now();
      return Math.max(0, Math.floor((end - start) / 1000) - (session.total_paused_seconds || 0));
    };
    setElapsed(calc());
    if (session.status !== 'in_progress') return;
    const id = window.setInterval(() => setElapsed(calc()), 1000);
    return () => window.clearInterval(id);
  }, [session?.id, session?.started_at, session?.status, session?.paused_at, session?.ended_at, session?.total_paused_seconds]);

  useEffect(() => {
    const update = () => setTimerDisplay(timer.getRemainingSeconds());
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [timer.isRunning, timer.isPaused, timer.endsAtMs, timer.remainingWhenPausedMs]);

  const persistSession = async (next: WorkoutSession, immediateSync = false) => {
    if (!user) return;
    const stamped = { ...next, updated_at: new Date().toISOString() };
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
    if (immediateSync || navigator.onLine) {
      runSyncCycle(user.id, (st, info) => setSyncState(st, info));
    } else {
      setSyncState('offline');
    }
  };

  if (!session) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-bg px-6 text-center">
        <p className="text-sm text-textSecondary">Workout session not found.</p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="mt-4 min-h-[44px] rounded-xl bg-accent px-5 text-sm font-semibold text-bg"
        >
          Back to Home
        </button>
      </div>
    );
  }

  const completedSets = session.exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.is_completed && s.set_type !== 'warmup').length,
    0
  );
  const totalWorkingSets = session.exercises.reduce(
    (acc, ex) => acc + (ex.is_warmup ? 0 : Math.max(ex.sets.length, ex.target_sets)),
    0
  );
  const completedExercises = session.exercises.filter((ex) => {
    const done = ex.sets.filter((s) => s.is_completed).length;
    return ex.is_completed || (done > 0 && done >= ex.sets.length);
  }).length;
  const totalReps = session.exercises.reduce(
    (acc, ex) =>
      acc +
      ex.sets.reduce((sAcc, st) => sAcc + (st.is_completed && st.set_type !== 'warmup' ? st.reps || 0 : 0), 0),
    0
  );
  const volumeKg = calculateSessionVolumeKg(session);

  const activeExercise =
    session.exercises.find((ex) => {
      if (ex.is_skipped || ex.is_completed) return false;
      const done = ex.sets.filter((s) => s.is_completed).length;
      return done < ex.sets.length;
    }) || session.exercises[0];

  const togglePause = () => {
    setMenuOpen(false);
    const nowIso = new Date().toISOString();
    if (session.status === 'in_progress') {
      persistSession({ ...session, status: 'paused', paused_at: nowIso });
    } else if (session.status === 'paused') {
      const pausedSince = session.paused_at ? new Date(session.paused_at).getTime() : Date.now();
      const extraPaused = Math.max(0, Math.floor((Date.now() - pausedSince) / 1000));
      persistSession({
        ...session,
        status: 'in_progress',
        paused_at: null,
        total_paused_seconds: (session.total_paused_seconds || 0) + extraPaused,
      });
    }
  };

  const handleOpenRestTimer = () => {
    if (timer.isRunning) {
      timer.setExpanded(true);
    } else {
      timer.start({
        seconds: activeExercise?.rest_seconds || user?.preferences?.default_rest_seconds || 90,
        exerciseName: activeExercise?.exercise_name_snapshot || session.name,
        expand: true,
      });
    }
  };

  const handleAddExercise = (ex: Exercise) => {
    const newWe: WorkoutExercise = {
      id: crypto.randomUUID(),
      session_id: session.id,
      exercise_id: ex.id,
      exercise_name_snapshot: ex.name,
      primary_muscle_snapshot: ex.primary_muscle_id,
      equipment_snapshot: ex.equipment_id,
      tracking_type_snapshot: ex.tracking_type,
      weight_convention_snapshot: ex.weight_convention,
      section_label: 'Added',
      order_index: session.exercises.length,
      is_warmup: false,
      is_skipped: false,
      is_completed: false,
      target_sets: 3,
      target_min_reps: 8,
      target_max_reps: 12,
      rest_seconds: user?.preferences?.default_rest_seconds || 90,
      weight_increment_kg: user?.preferences?.default_weight_increment_kg || 2.5,
      notes: '',
      sets: [1, 2, 3].map((num) => ({
        id: crypto.randomUUID(),
        set_number: num,
        set_type: 'working',
        weight_kg: null,
        reps: null,
        duration_seconds: null,
        distance_meters: null,
        is_completed: false,
      })),
    };
    persistSession({ ...session, exercises: [...session.exercises, newWe] });
  };

  const handleFinishWorkout = async () => {
    if (savingFinish) return;
    setSavingFinish(true);
    try {
      const nowIso = new Date().toISOString();
      await persistSession(
        {
          ...session,
          status: 'completed',
          ended_at: nowIso,
          duration_seconds: elapsed,
        },
        true
      );
      navigate('/', { replace: true });
    } finally {
      setSavingFinish(false);
    }
  };

  const handleDiscardWorkout = async () => {
    if (!user) return;
    setMenuOpen(false);
    if (!window.confirm('Discard this workout? All logged sets will be removed.')) return;
    await db.sessions.delete(scopedKey(user.id, session.id));
    await enqueueSyncOperation(user.id, 'workout_session', session.id, 'delete', session.version, {});
    removeSessionLocal(session.id);
    navigate('/', { replace: true });
  };

  const progressPct =
    totalWorkingSets > 0 ? Math.min(100, (completedSets / totalWorkingSets) * 100) : 0;

  return (
    <div className="mx-auto min-h-[100dvh] max-w-lg bg-bg px-4 pb-44 safe-top">
      {/* Header */}
      <div className="relative flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label="Back to Home"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="truncate text-center text-[17px] font-bold text-textPrimary">{session.name}</h1>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Workout options"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-12 z-20 w-48 overflow-hidden rounded-xl border border-borderSubtle bg-elevated py-1 shadow-xl">
            <button
              type="button"
              onClick={togglePause}
              className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-textPrimary hover:bg-surface"
            >
              {session.status === 'paused' ? <Play className="h-4 w-4 text-accent" /> : <Pause className="h-4 w-4" />}
              {session.status === 'paused' ? 'Resume Timer' : 'Pause Workout'}
            </button>
            <button
              type="button"
              onClick={handleDiscardWorkout}
              className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-danger hover:bg-surface"
            >
              <Trash2 className="h-4 w-4" /> Discard Workout
            </button>
          </div>
        )}
      </div>

      {/* Compact Rest Timer Bar */}
      <button
        type="button"
        onClick={handleOpenRestTimer}
        className="mt-4 flex min-h-[50px] w-full items-center justify-between rounded-2xl border border-accent/60 bg-surface px-4 transition hover:bg-elevated"
      >
        <div className="flex items-center gap-2.5">
          <Timer className="h-4 w-4 text-accent" />
          <span className="text-sm font-semibold text-textPrimary">Rest Timer</span>
        </div>
        <div className="flex items-center gap-2 text-accent">
          <span className="tabular-nums text-[15px] font-bold">
            {timer.isRunning
              ? formatDuration(timerDisplay)
              : formatDuration(activeExercise?.rest_seconds || user?.preferences?.default_rest_seconds || 90)}
          </span>
          <Maximize2 className="h-4 w-4" />
        </div>
      </button>

      {/* Duration & Progress Card */}
      <div className="mt-3.5 rounded-card border border-borderSubtle bg-surface p-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs text-textSecondary">Duration</p>
            <p className="mt-0.5 tabular-nums text-[28px] font-bold leading-none text-textPrimary">
              {formatDuration(elapsed)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-semibold text-textPrimary">
              {completedExercises} of {session.exercises.length} exercises
            </p>
            <p className="mt-0.5 text-xs text-textSecondary">
              {completedSets} of {totalWorkingSets} working sets
            </p>
          </div>
        </div>
        <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {/* Exercise Cards */}
      <div className="mt-4 space-y-2.5">
        {session.exercises.map((ex) => {
          const doneCount = ex.sets.filter((s) => s.is_completed).length;
          const allDone = ex.is_completed || (doneCount > 0 && doneCount >= ex.sets.length);
          const isActive = !allDone && !ex.is_skipped && activeExercise?.id === ex.id;
          return (
            <button
              key={ex.id}
              type="button"
              onClick={() => navigate(`/workout/${session.id}/exercise/${ex.id}`)}
              className={`flex min-h-[68px] w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition ${
                isActive
                  ? 'border-accent bg-accent/10'
                  : 'border-borderSubtle bg-surface hover:bg-elevated/60'
              } ${ex.is_skipped ? 'opacity-65' : ''}`}
            >
              <div className="flex min-w-0 items-center gap-3.5">
                {allDone ? (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-accent bg-accent/15 text-accent">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </span>
                ) : isActive ? (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-accent">
                    <span className="h-2.5 w-2.5 rounded-full bg-accent" />
                  </span>
                ) : ex.is_skipped ? (
                  <SkipForward className="h-5 w-5 shrink-0 text-textSecondary" />
                ) : (
                  <Circle className="h-6 w-6 shrink-0 text-textSecondary/60" strokeWidth={1.75} />
                )}

                <div className="min-w-0">
                  <p
                    className={`truncate text-[15px] font-semibold text-textPrimary ${
                      ex.is_skipped ? 'line-through text-textSecondary' : ''
                    }`}
                  >
                    {ex.exercise_name_snapshot}
                  </p>
                  <p className={`mt-0.5 text-xs ${isActive ? 'text-accent font-medium' : 'text-textSecondary'}`}>
                    {ex.is_skipped
                      ? 'Skipped'
                      : allDone
                      ? `${doneCount} / ${ex.sets.length} sets completed`
                      : isActive
                      ? `${doneCount} / ${ex.sets.length} sets · Active now`
                      : `${doneCount} / ${ex.sets.length} sets`}
                  </p>
                </div>
              </div>
              <ChevronRight className={`h-4 w-4 shrink-0 ${isActive ? 'text-accent' : 'text-textSecondary'}`} />
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-borderSubtle bg-surface text-sm font-semibold text-textPrimary transition hover:bg-elevated"
        >
          <Plus className="h-4 w-4 text-accent" /> Add Exercise
        </button>
      </div>

      {/* Fixed Bottom Action Stack */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-borderSubtle bg-bg/95 px-4 pt-3 backdrop-blur-md safe-bottom-bar">
        <div className="mx-auto max-w-lg space-y-2.5">
          {activeExercise && (
            <button
              type="button"
              onClick={() => navigate(`/workout/${session.id}/exercise/${activeExercise.id}`)}
              className="flex min-h-[50px] w-full items-center justify-center rounded-2xl bg-accent text-[15px] font-bold text-bg transition hover:brightness-105"
            >
              Resume Current Exercise
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSummary(true)}
            className="flex min-h-[48px] w-full items-center justify-center rounded-2xl border border-borderSubtle bg-surface text-[15px] font-semibold text-textPrimary transition hover:bg-elevated"
          >
            Finish Workout
          </button>
        </div>
      </div>

      {/* Finish Summary Modal */}
      {showSummary && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-card border border-borderSubtle bg-surface p-5">
            <h2 className="text-xl font-bold text-textPrimary">Workout Summary</h2>
            <p className="mt-0.5 text-sm text-textSecondary">{session.name}</p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-elevated p-3">
                <p className="text-xs text-textSecondary">Duration</p>
                <p className="tabular-nums text-lg font-bold text-textPrimary">{formatDuration(elapsed)}</p>
              </div>
              <div className="rounded-xl bg-elevated p-3">
                <p className="text-xs text-textSecondary">Volume</p>
                <p className="tabular-nums text-lg font-bold text-accent">
                  {displayWeight(volumeKg, unit)} {unit}
                </p>
              </div>
              <div className="rounded-xl bg-elevated p-3">
                <p className="text-xs text-textSecondary">Completed Sets</p>
                <p className="tabular-nums text-lg font-bold text-textPrimary">{completedSets}</p>
              </div>
              <div className="rounded-xl bg-elevated p-3">
                <p className="text-xs text-textSecondary">Working Reps</p>
                <p className="tabular-nums text-lg font-bold text-textPrimary">{totalReps}</p>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={savingFinish}
                onClick={handleFinishWorkout}
                className="min-h-[48px] w-full rounded-xl bg-accent font-bold text-bg disabled:opacity-60"
              >
                {savingFinish ? 'Saving…' : 'Save Workout'}
              </button>
              <button
                type="button"
                onClick={() => setShowSummary(false)}
                className="min-h-[44px] w-full rounded-xl border border-borderSubtle bg-elevated text-sm font-medium text-textPrimary"
              >
                Continue Workout
              </button>
            </div>
          </div>
        </div>
      )}

      <ExercisePickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handleAddExercise}
      />
    </div>
  );
}
