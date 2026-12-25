import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Flag,
  Pause,
  Play,
  Plus,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { ExercisePickerModal } from '../components/ExercisePickerModal';
import { SyncBadge } from '../components/SyncBadge';
import { useAppStore } from '../stores/appStore';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { Exercise, WorkoutExercise, WorkoutSession } from '../types';
import { displayWeight, formatDuration } from '../utils/format';
import { calculateSessionVolumeKg } from '../utils/progression';

export function ActiveWorkoutPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { user, sessions, upsertSessionLocal, removeSessionLocal, setSyncState } = useAppStore();
  const unit = user?.preferences?.unit_system || 'kg';

  const session = useMemo(
    () => sessions.find((s) => s.id === sessionId) || null,
    [sessions, sessionId]
  );

  const [elapsed, setElapsed] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [savingFinish, setSavingFinish] = useState(false);

  useEffect(() => {
    if (!session) return;
    const calc = () => {
      const start = new Date(session.started_at).getTime();
      const end = session.status === 'paused' && session.paused_at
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
    (acc, ex) => acc + ex.sets.filter((s) => s.is_completed).length,
    0
  );
  const totalPlannedSets = session.exercises.reduce((acc, ex) => acc + Math.max(ex.sets.length, ex.target_sets), 0);
  const completedExercises = session.exercises.filter((ex) => ex.is_completed || ex.is_skipped).length;
  const totalReps = session.exercises.reduce(
    (acc, ex) => acc + ex.sets.reduce((sAcc, st) => sAcc + (st.is_completed && st.set_type !== 'warmup' ? st.reps || 0 : 0), 0),
    0
  );
  const volumeKg = calculateSessionVolumeKg(session);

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

  const handleSkipExercise = (e: React.MouseEvent, weId: string) => {
    e.stopPropagation();
    persistSession({
      ...session,
      exercises: session.exercises.map((x) => (x.id === weId ? { ...x, is_skipped: !x.is_skipped } : x)),
    });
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
    if (!window.confirm('Discard this workout? All logged sets in this session will be removed.')) return;
    await db.sessions.delete(scopedKey(user.id, session.id));
    await enqueueSyncOperation(user.id, 'workout_session', session.id, 'delete', session.version, {});
    removeSessionLocal(session.id);
    navigate('/', { replace: true });
  };

  return (
    <div className="mx-auto min-h-[100dvh] max-w-lg bg-bg px-4 pb-28 safe-top-lg safe-bottom">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('/')}
          aria-label="Save and return home"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-sm font-semibold text-textPrimary">{session.name}</p>
          <p className="tabular-nums text-xs font-medium text-accent">
            {formatDuration(elapsed)} {session.status === 'paused' ? '• Paused' : ''}
          </p>
        </div>
        <SyncBadge />
      </div>

      {/* Progress & Pause */}
      <div className="mt-4 rounded-card border border-borderSubtle bg-surface p-3.5">
        <div className="flex items-center justify-between text-xs text-textSecondary">
          <span>
            {completedExercises}/{session.exercises.length} exercises • {completedSets}/{totalPlannedSets} sets
          </span>
          <button
            type="button"
            onClick={togglePause}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-borderSubtle bg-elevated px-2.5 text-xs font-medium text-textPrimary"
          >
            {session.status === 'paused' ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            {session.status === 'paused' ? 'Resume' : 'Pause'}
          </button>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: `${totalPlannedSets > 0 ? Math.min(100, (completedSets / totalPlannedSets) * 100) : 0}%` }}
          />
        </div>
      </div>

      {/* Exercise List */}
      <div className="mt-4 space-y-2.5">
        {session.exercises.map((ex) => {
          const doneCount = ex.sets.filter((s) => s.is_completed).length;
          const allDone = doneCount > 0 && doneCount >= ex.sets.length;
          return (
            <button
              key={ex.id}
              type="button"
              onClick={() => navigate(`/workout/${session.id}/exercise/${ex.id}`)}
              className={`flex w-full items-center justify-between rounded-card border p-4 text-left transition ${
                allDone || ex.is_completed
                  ? 'border-accent/40 bg-accent/5'
                  : ex.is_skipped
                  ? 'border-borderSubtle bg-surface/50 opacity-60'
                  : 'border-borderSubtle bg-surface hover:bg-elevated'
              }`}
            >
              <div className="min-w-0 pr-3">
                <div className="flex items-center gap-2">
                  {(allDone || ex.is_completed) && <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />}
                  <p className="truncate text-sm font-semibold text-textPrimary">{ex.exercise_name_snapshot}</p>
                </div>
                <p className="mt-1 text-xs text-textSecondary">
                  {ex.is_warmup ? 'Warm-up • ' : ''}
                  {doneCount}/{ex.sets.length} sets • Target {ex.target_min_reps ?? 8}–{ex.target_max_reps ?? 12}
                  {ex.is_skipped ? ' • Skipped' : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => handleSkipExercise(e, ex.id)}
                  aria-label="Skip exercise"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-textSecondary"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
                <ChevronRight className="h-4 w-4 text-textSecondary" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Add Exercise + Notes */}
      <button
        type="button"
        onClick={() => setPickerOpen(true)}
        className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-accent/50 bg-accent/5 text-sm font-medium text-accent"
      >
        <Plus className="h-4 w-4" /> Add Exercise
      </button>

      <div className="mt-4">
        <label className="mb-1.5 block text-xs font-medium text-textSecondary">Workout Notes</label>
        <textarea
          rows={2}
          value={session.notes}
          onChange={(e) => persistSession({ ...session, notes: e.target.value })}
          placeholder="How did today's session feel?"
          className="w-full rounded-card border border-borderSubtle bg-surface px-3.5 py-2.5 text-sm text-textPrimary outline-none focus:border-accent"
        />
      </div>

      {/* Fixed Finish Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-borderSubtle bg-surface/95 px-4 pt-4 backdrop-blur-md safe-bottom-bar">
        <div className="mx-auto flex max-w-lg gap-3">
          <button
            type="button"
            onClick={handleDiscardWorkout}
            aria-label="Discard workout"
            className="flex min-h-[48px] w-12 items-center justify-center rounded-xl border border-danger/40 bg-danger/10 text-danger"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowSummary(true)}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-accent text-base font-bold text-bg"
          >
            <Flag className="h-4 w-4" /> Finish Workout
          </button>
        </div>
      </div>

      {/* Finish Summary Modal */}
      {showSummary && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-card border border-borderSubtle bg-surface p-5">
            <h2 className="text-xl font-bold text-textPrimary">Workout Summary</h2>
            <p className="mt-1 text-sm text-textSecondary">{session.name}</p>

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
