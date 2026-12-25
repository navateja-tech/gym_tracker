import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  GripVertical,
  ListChecks,
  Pause,
  Play,
  Plus,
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

function formatMuscleTag(muscle: string): string {
  const m = (muscle || '').toLowerCase();
  if (m.includes('chest')) return 'Chest';
  if (m.includes('delt') || m.includes('shoulder') || m.includes('rotator')) return 'Shoulders';
  if (m.includes('bicep') || m.includes('brachialis')) return 'Biceps';
  if (m.includes('tricep')) return 'Triceps';
  if (m.includes('lat') || m.includes('back') || m.includes('trap') || m.includes('rhomboid')) return 'Back';
  if (m.includes('quad') || m.includes('hamstring') || m.includes('glute') || m.includes('calv') || m.includes('adduct') || m.includes('abduct')) return 'Legs';
  if (m.includes('ab') || m.includes('oblique') || m.includes('core')) return 'Core';
  if (m.includes('wrist') || m.includes('grip') || m.includes('forearm') || m.includes('brachioradialis')) return 'Forearms';
  return (muscle || 'General').replace(/_/g, ' ');
}

function ElapsedClock({ session }: { session: WorkoutSession }) {
  const [elapsed, setElapsed] = useState(() => {
    const start = new Date(session.started_at).getTime();
    const end =
      session.status === 'paused' && session.paused_at
        ? new Date(session.paused_at).getTime()
        : session.ended_at
        ? new Date(session.ended_at).getTime()
        : Date.now();
    return Math.max(0, Math.floor((end - start) / 1000) - (session.total_paused_seconds || 0));
  });

  useEffect(() => {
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
  }, [session.started_at, session.status, session.paused_at, session.ended_at, session.total_paused_seconds]);

  return <span>{formatDuration(elapsed)}</span>;
}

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

  const [warmupOpen, setWarmupOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [savingFinish, setSavingFinish] = useState(false);

  const computeElapsedSeconds = () => {
    if (!session) return 0;
    const start = new Date(session.started_at).getTime();
    const end =
      session.status === 'paused' && session.paused_at
        ? new Date(session.paused_at).getTime()
        : session.ended_at
        ? new Date(session.ended_at).getTime()
        : Date.now();
    return Math.max(0, Math.floor((end - start) / 1000) - (session.total_paused_seconds || 0));
  };

  const previousByExerciseId = useMemo(() => {
    const map = new Map<string, WorkoutExercise>();
    for (const s of sessions) {
      if (s.status !== 'completed' || s.id === sessionId) continue;
      for (const we of s.exercises) {
        if (!map.has(we.exercise_id) && we.sets.some((st) => st.is_completed)) {
          map.set(we.exercise_id, we);
        }
      }
    }
    return map;
  }, [sessions, sessionId]);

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
          Back to Routine
        </button>
      </div>
    );
  }

  const warmups = session.exercises.filter((e) => e.is_warmup);
  const mainExercises = session.exercises.filter((e) => !e.is_warmup);

  const completedSets = session.exercises.reduce(
    (acc, ex) => acc + ex.sets.filter((s) => s.is_completed && s.set_type !== 'warmup').length,
    0
  );
  const totalReps = session.exercises.reduce(
    (acc, ex) =>
      acc +
      ex.sets.reduce((sAcc, st) => sAcc + (st.is_completed && st.set_type !== 'warmup' ? st.reps || 0 : 0), 0),
    0
  );
  const volumeKg = calculateSessionVolumeKg(session);

  const handleOpenRestTimer = () => {
    if (timer.isRunning) {
      timer.setExpanded(true);
    } else {
      timer.start({
        seconds: user?.preferences?.default_rest_seconds || 90,
        exerciseName: session.name,
        expand: true,
      });
    }
  };

  const togglePause = () => {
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

  const handleToggleWarmupDone = (weId: string) => {
    const nextExercises = session.exercises.map((ex) => {
      if (ex.id !== weId) return ex;
      const nextDone = !ex.is_completed;
      return {
        ...ex,
        is_completed: nextDone,
        sets: ex.sets.map((s) => ({
          ...s,
          is_completed: nextDone,
          completed_at: nextDone ? new Date().toISOString() : null,
        })),
      };
    });
    persistSession({ ...session, exercises: nextExercises });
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
          duration_seconds: computeElapsedSeconds(),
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
    if (!window.confirm('Discard this workout? All logged sets will be removed.')) return;
    await db.sessions.delete(scopedKey(user.id, session.id));
    await enqueueSyncOperation(user.id, 'workout_session', session.id, 'delete', session.version, {});
    removeSessionLocal(session.id);
    navigate('/', { replace: true });
  };

  return (
    <div className="mx-auto min-h-[100dvh] max-w-lg bg-bg px-4 pb-32 safe-top">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label="Back"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary transition hover:bg-elevated"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <h1 className="truncate px-1 text-center text-[17px] font-bold text-textPrimary">
          {session.name}
        </h1>

        <button
          type="button"
          onClick={handleOpenRestTimer}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-borderSubtle bg-surface px-3.5 text-sm font-semibold text-textPrimary transition hover:bg-elevated"
        >
          <Timer className="h-4 w-4 text-accent" />
          <span>Timer</span>
        </button>
      </div>

      {/* Collapsible Warm-Up Checklist */}
      {warmups.length > 0 && (
        <div className="mt-4 overflow-hidden rounded-2xl border border-borderSubtle bg-surface">
          <button
            type="button"
            onClick={() => setWarmupOpen((v) => !v)}
            className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left transition hover:bg-elevated/50"
          >
            <div className="flex items-center gap-2.5">
              <ListChecks className="h-4 w-4 text-electric" />
              <span className="text-sm font-semibold text-textPrimary">
                Warm-Up Checklist ({warmups.length} {warmups.length === 1 ? 'item' : 'items'})
              </span>
            </div>
            {warmupOpen ? (
              <ChevronUp className="h-4 w-4 text-textSecondary" />
            ) : (
              <ChevronDown className="h-4 w-4 text-textSecondary" />
            )}
          </button>

          {warmupOpen && (
            <div className="divide-y divide-borderSubtle border-t border-borderSubtle">
              {warmups.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => handleToggleWarmupDone(w.id)}
                  className="flex min-h-[50px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition hover:bg-elevated/40"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition ${
                        w.is_completed
                          ? 'border-accent bg-accent text-bg'
                          : 'border-borderSubtle bg-elevated text-transparent'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                    </span>
                    <span
                      className={`text-sm font-medium ${
                        w.is_completed ? 'text-textSecondary line-through' : 'text-textPrimary'
                      }`}
                    >
                      {w.exercise_name_snapshot}
                    </span>
                  </div>
                  <span className="tabular-nums text-xs text-textSecondary">
                    {w.target_sets} × {w.target_min_reps ?? 10}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Exercise Cards */}
      <div className="mt-4 space-y-3">
        {mainExercises.map((ex) => {
          const doneCount = ex.sets.filter((s) => s.is_completed).length;
          const allDone = ex.is_completed || (doneCount > 0 && doneCount >= ex.sets.length);
          const prev = previousByExerciseId.get(ex.exercise_id);
          const prevDoneSets = prev?.sets.filter((s) => s.is_completed && s.set_type === 'working') || [];
          const topPrev = prevDoneSets[0];

          return (
            <button
              key={ex.id}
              type="button"
              onClick={() => navigate(`/workout/${session.id}/exercise/${ex.id}`)}
              className={`flex min-h-[78px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition active:scale-[0.99] ${
                allDone
                  ? 'border-accent/50 bg-accent/5'
                  : 'border-borderSubtle bg-surface hover:bg-elevated'
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <GripVertical className="h-4 w-4 shrink-0 text-textSecondary/40" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[16px] font-bold text-textPrimary">
                      {ex.exercise_name_snapshot}
                    </p>
                    <span className="inline-flex shrink-0 items-center rounded-full bg-electric/15 px-2.5 py-0.5 text-[11px] font-semibold text-electric">
                      {formatMuscleTag(ex.primary_muscle_snapshot)}
                    </span>
                  </div>
                  <p className="mt-1 tabular-nums text-[13px] text-textSecondary">
                    {doneCount > 0
                      ? `${doneCount} / ${ex.sets.length} sets logged`
                      : topPrev && topPrev.weight_kg !== null
                      ? `Last: ${prevDoneSets.length} sets · ${displayWeight(topPrev.weight_kg, unit)} ${unit} × ${topPrev.reps ?? 0}`
                      : `${ex.target_sets} sets · ${ex.target_min_reps ?? 8}–${ex.target_max_reps ?? 12} reps`}
                  </p>
                </div>
              </div>
              {allDone ? (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-bg">
                  <Check className="h-4 w-4" strokeWidth={3} />
                </span>
              ) : (
                <ChevronRight className="h-5 w-5 shrink-0 text-accent" strokeWidth={2.2} />
              )}
            </button>
          );
        })}

        {/* Add Exercise Button */}
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-bg transition hover:brightness-105"
        >
          <Plus className="h-5 w-5" strokeWidth={2.5} />
          <span>Add Exercise</span>
        </button>
      </div>

      {/* Compact Fixed Bottom Workout Control Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-borderSubtle bg-bg px-4 pt-3 safe-bottom-bar">
        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          <button
            type="button"
            onClick={togglePause}
            aria-label={session.status === 'paused' ? 'Resume workout' : 'Pause workout'}
            className="flex min-h-[48px] items-center gap-1.5 rounded-xl border border-borderSubtle bg-surface px-3.5 text-sm font-semibold tabular-nums text-textPrimary transition-transform active:scale-95"
          >
            {session.status === 'paused' ? (
              <Play className="h-4 w-4 text-accent" />
            ) : (
              <Pause className="h-4 w-4 text-textSecondary" />
            )}
            <ElapsedClock session={session} />
          </button>

          <button
            type="button"
            onClick={() => setShowSummary(true)}
            className="flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-sm font-bold text-textPrimary transition hover:bg-elevated"
          >
            Finish Workout
          </button>

          <button
            type="button"
            onClick={handleDiscardWorkout}
            aria-label="Discard workout"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-danger/30 bg-danger/10 text-danger"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Finish Summary Modal */}
      {showSummary && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-2xl border border-borderSubtle bg-surface p-5">
            <h2 className="text-xl font-bold text-textPrimary">Workout Summary</h2>
            <p className="mt-0.5 text-sm text-textSecondary">{session.name}</p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-borderSubtle bg-bg p-3">
                <p className="text-xs text-textSecondary">Duration</p>
                <p className="tabular-nums text-lg font-bold text-textPrimary">{formatDuration(computeElapsedSeconds())}</p>
              </div>
              <div className="rounded-xl border border-borderSubtle bg-bg p-3">
                <p className="text-xs text-textSecondary">Volume</p>
                <p className="tabular-nums text-lg font-bold text-accent">
                  {displayWeight(volumeKg, unit)} {unit}
                </p>
              </div>
              <div className="rounded-xl border border-borderSubtle bg-bg p-3">
                <p className="text-xs text-textSecondary">Completed Sets</p>
                <p className="tabular-nums text-lg font-bold text-textPrimary">{completedSets}</p>
              </div>
              <div className="rounded-xl border border-borderSubtle bg-bg p-3">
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
