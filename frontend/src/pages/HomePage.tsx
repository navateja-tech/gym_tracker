import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Clock, Play, Plus, RotateCcw, Settings } from 'lucide-react';
import { SyncBadge } from '../components/SyncBadge';
import { useAppStore } from '../stores/appStore';
import { apiRequest } from '../services/api';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { RoutineDay, WorkoutExercise, WorkoutSession } from '../types';
import { displayWeight, getWeekdayIndex, todayIso, WEEKDAY_NAMES, WEEKDAY_SHORT } from '../utils/format';

export function HomePage() {
  const navigate = useNavigate();
  const {
    user,
    routines,
    exercises,
    sessions,
    activeSession,
    upsertSessionLocal,
    setSyncState,
  } = useAppStore();

  const todayWeekday = getWeekdayIndex();
  const [selectedWeekday, setSelectedWeekday] = useState(todayWeekday);
  const [starting, setStarting] = useState(false);

  const unit = user?.preferences?.unit_system || 'kg';
  const activeRoutine = useMemo(
    () => routines.find((r) => r.is_active && !r.is_archived) || routines.find((r) => !r.is_archived) || null,
    [routines]
  );

  const selectedDay: RoutineDay | null = useMemo(() => {
    if (!activeRoutine) return null;
    return activeRoutine.days.find((d) => d.weekday === selectedWeekday) || null;
  }, [activeRoutine, selectedWeekday]);

  const weekDates = useMemo(() => {
    const now = new Date();
    const diffToMon = (now.getDay() + 6) % 7;
    const mon = new Date(now);
    mon.setDate(now.getDate() - diffToMon);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return { weekday: i, iso: `${y}-${m}-${day}`, dayNum: d.getDate() };
    });
  }, []);

  const completedDates = useMemo(
    () => new Set(sessions.filter((s) => s.status === 'completed').map((s) => s.workout_date)),
    [sessions]
  );

  const plannedWorkoutsCount = useMemo(
    () => (activeRoutine ? activeRoutine.days.filter((d) => !d.is_rest_day).length : 0),
    [activeRoutine]
  );

  const completedThisWeek = weekDates.filter((w) => completedDates.has(w.iso)).length;

  const previousByExerciseId = useMemo(() => {
    const map = new Map<string, WorkoutExercise>();
    for (const s of sessions) {
      if (s.status !== 'completed') continue;
      for (const we of s.exercises) {
        if (!map.has(we.exercise_id) && we.sets.some((st) => st.is_completed)) {
          map.set(we.exercise_id, we);
        }
      }
    }
    return map;
  }, [sessions]);

  const estimatedMinutes = useMemo(() => {
    if (!selectedDay || selectedDay.is_rest_day) return 0;
    const totalSets = selectedDay.exercises.reduce((acc, e) => acc + (e.target_sets || 3), 0);
    return Math.max(15, Math.round(totalSets * 2.5));
  }, [selectedDay]);

  const startWorkout = async (day: RoutineDay | null, customName?: string) => {
    if (!user) return;
    setStarting(true);
    try {
      const nowIso = new Date().toISOString();
      const sessionId = crypto.randomUUID();
      const workoutExercises: WorkoutExercise[] = (day?.exercises || []).map((re, idx) => {
        const exRef = exercises.find((x) => x.id === re.exercise_id);
        const prev = previousByExerciseId.get(re.exercise_id);
        const prevCompletedSets = prev?.sets.filter((s) => s.is_completed && s.set_type === 'working') || [];
        const targetSets = re.target_sets || (re.is_warmup ? 1 : 3);
        const sets = Array.from({ length: targetSets }, (_, sIdx) => {
          const prevSet = prevCompletedSets[sIdx];
          return {
            id: crypto.randomUUID(),
            set_number: sIdx + 1,
            set_type: (re.is_warmup ? 'warmup' : 'working') as 'warmup' | 'working',
            weight_kg:
              user.preferences?.auto_prefill_previous && prevSet ? prevSet.weight_kg : null,
            reps:
              user.preferences?.auto_prefill_previous && prevSet ? prevSet.reps : null,
            duration_seconds: null,
            distance_meters: null,
            is_completed: false,
          };
        });

        return {
          id: crypto.randomUUID(),
          session_id: sessionId,
          exercise_id: re.exercise_id,
          exercise_name_snapshot: re.exercise_name || exRef?.name || 'Exercise',
          primary_muscle_snapshot: re.primary_muscle_id || exRef?.primary_muscle_id || 'other',
          equipment_snapshot: re.equipment_id || exRef?.equipment_id || 'other',
          tracking_type_snapshot: re.tracking_type || exRef?.tracking_type || 'weight_reps',
          weight_convention_snapshot: exRef?.weight_convention || 'total',
          section_label: re.section_label || 'Main',
          order_index: idx,
          is_warmup: re.is_warmup,
          is_skipped: false,
          is_completed: false,
          target_sets: targetSets,
          target_min_reps: re.target_min_reps,
          target_max_reps: re.target_max_reps,
          rest_seconds: re.rest_seconds || user.preferences?.default_rest_seconds || 90,
          weight_increment_kg: re.weight_increment_kg || user.preferences?.default_weight_increment_kg || 2.5,
          superset_group: re.superset_group || null,
          notes: re.notes || '',
          sets,
        };
      });

      const session: WorkoutSession = {
        id: sessionId,
        routine_id: activeRoutine?.id || null,
        routine_day_id: day?.id || null,
        name: customName || day?.name || 'Custom Workout',
        status: 'in_progress',
        workout_date: todayIso(),
        started_at: nowIso,
        total_paused_seconds: 0,
        notes: '',
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
        exercises: workoutExercises,
      };

      // Save immediately to IndexedDB
      await db.sessions.put({
        key: scopedKey(user.id, session.id),
        user_id: user.id,
        id: session.id,
        data: session,
        updated_at: nowIso,
      });
      await enqueueSyncOperation(user.id, 'workout_session', session.id, 'upsert', 0, session as unknown as Record<string, unknown>);
      upsertSessionLocal(session);

      if (navigator.onLine) {
        apiRequest('/api/v1/workouts', {
          method: 'POST',
          body: JSON.stringify({ ...session, idempotency_key: `start:${session.id}` }),
        })
          .then(() => runSyncCycle(user.id, (st, info) => setSyncState(st, info)))
          .catch(() => setSyncState('pending'));
      } else {
        setSyncState('offline');
      }

      navigate(`/workout/${session.id}`);
    } finally {
      setStarting(false);
    }
  };

  const handleManualSync = () => {
    if (!user) return;
    runSyncCycle(user.id, (st, info) => setSyncState(st, info));
  };

  const nextWorkoutDay = useMemo(() => {
    if (!activeRoutine) return null;
    for (let offset = 1; offset <= 7; offset++) {
      const idx = (selectedWeekday + offset) % 7;
      const d = activeRoutine.days.find((x) => x.weekday === idx && !x.is_rest_day);
      if (d) return d;
    }
    return null;
  }, [activeRoutine, selectedWeekday]);

  const formattedDate = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 pt-4 safe-top">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-textSecondary">{formattedDate}</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-textPrimary">
            {activeRoutine ? activeRoutine.name : 'Gym Tracker'}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <SyncBadge onClick={handleManualSync} />
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label="Open settings"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary"
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Weekly Calendar Strip */}
      <div className="mt-5 grid grid-cols-7 gap-1.5">
        {weekDates.map((w) => {
          const isSelected = w.weekday === selectedWeekday;
          const isToday = w.weekday === todayWeekday;
          const isDone = completedDates.has(w.iso);
          return (
            <button
              key={w.iso}
              type="button"
              onClick={() => setSelectedWeekday(w.weekday)}
              className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border transition ${
                isSelected
                  ? 'border-accent bg-accent/15 text-textPrimary'
                  : 'border-borderSubtle bg-surface text-textSecondary'
              }`}
            >
              <span className="text-[11px] font-medium">{WEEKDAY_SHORT[w.weekday]}</span>
              <span className={`tabular-nums text-sm font-bold ${isToday ? 'text-accent' : ''}`}>{w.dayNum}</span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isDone ? 'bg-accent' : 'bg-transparent'
                }`}
              />
            </button>
          );
        })}
      </div>

      {/* Weekly Progress Bar */}
      <div className="mt-4 flex items-center justify-between text-xs text-textSecondary">
        <span>Weekly progress</span>
        <span className="tabular-nums font-medium text-textPrimary">
          {completedThisWeek} / {plannedWorkoutsCount || 0} completed
        </span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{
            width: `${plannedWorkoutsCount > 0 ? Math.min(100, (completedThisWeek / plannedWorkoutsCount) * 100) : 0}%`,
          }}
        />
      </div>

      {/* Resume Unfinished Workout Banner */}
      {activeSession && (
        <button
          type="button"
          onClick={() => navigate(`/workout/${activeSession.id}`)}
          className="mt-5 flex w-full items-center justify-between rounded-card border border-accent bg-accent/10 p-4 text-left"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-accent">Unfinished Workout</p>
            <p className="mt-0.5 text-base font-bold text-textPrimary">{activeSession.name}</p>
          </div>
          <span className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-bg">
            <RotateCcw className="h-4 w-4" /> Resume
          </span>
        </button>
      )}

      {/* Selected Day Card */}
      <div className="mt-5 rounded-card border border-borderSubtle bg-surface p-4">
        {!activeRoutine ? (
          <div className="py-6 text-center">
            <p className="text-sm text-textSecondary">No active routine configured yet.</p>
            <button
              type="button"
              onClick={() => navigate('/onboarding')}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-bg"
            >
              Set Up Routine
            </button>
          </div>
        ) : !selectedDay || selectedDay.is_rest_day ? (
          <div className="py-5 text-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-textSecondary">
              {WEEKDAY_NAMES[selectedWeekday]}
            </p>
            <h2 className="mt-1 text-xl font-bold text-textPrimary">Rest Day</h2>
            <p className="mt-1.5 text-sm text-textSecondary">Recovery helps muscles grow stronger.</p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={starting}
                onClick={() => startWorkout(null, 'Custom Workout')}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-accent font-semibold text-bg"
              >
                <Plus className="h-4 w-4" /> Start Custom Workout
              </button>
              {nextWorkoutDay && (
                <button
                  type="button"
                  onClick={() => setSelectedWeekday(nextWorkoutDay.weekday)}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1 rounded-xl border border-borderSubtle bg-elevated text-sm font-medium text-textPrimary"
                >
                  View Next: {WEEKDAY_SHORT[nextWorkoutDay.weekday]} — {nextWorkoutDay.name}
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-accent">
                  {WEEKDAY_NAMES[selectedWeekday]}
                </p>
                <h2 className="mt-0.5 text-xl font-bold text-textPrimary">{selectedDay.name}</h2>
                <div className="mt-1.5 flex items-center gap-3 text-xs text-textSecondary">
                  <span>{selectedDay.exercises.length} exercises</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> ~{estimatedMinutes} min
                  </span>
                </div>
              </div>
              {completedDates.has(weekDates[selectedWeekday].iso) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Done
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={starting}
              onClick={() => startWorkout(selectedDay)}
              className="mt-4 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-accent text-base font-bold text-bg transition hover:brightness-105 disabled:opacity-60"
            >
              <Play className="h-4 w-4 fill-current" />
              {selectedWeekday === todayWeekday ? 'Start Workout' : `Start ${WEEKDAY_SHORT[selectedWeekday]} Workout`}
            </button>

            <div className="mt-4 divide-y divide-borderSubtle">
              {selectedDay.exercises.map((ex, idx) => {
                const prev = previousByExerciseId.get(ex.exercise_id);
                const topSet = prev?.sets.find((s) => s.is_completed && s.set_type === 'working');
                return (
                  <div key={ex.id || idx} className="flex items-center justify-between py-3">
                    <div className="min-w-0 pr-3">
                      <p className="truncate text-sm font-medium text-textPrimary">
                        {ex.exercise_name || 'Exercise'}
                      </p>
                      <p className="text-xs text-textSecondary">
                        {ex.is_warmup ? 'Warm-up • ' : ''}
                        {ex.target_sets} × {ex.target_min_reps ?? 8}–{ex.target_max_reps ?? 12}
                        {ex.section_label ? ` • ${ex.section_label}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      {topSet && topSet.weight_kg !== null ? (
                        <p className="tabular-nums text-xs font-medium text-textSecondary">
                          {displayWeight(topSet.weight_kg, unit)} {unit} × {topSet.reps ?? 0}
                        </p>
                      ) : (
                        <p className="text-xs text-textSecondary/60">—</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
