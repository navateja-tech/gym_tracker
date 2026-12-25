import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronRight, Play, Settings } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { apiRequest } from '../services/api';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { RoutineDay, RoutineExercise, WorkoutExercise, WorkoutSession } from '../types';
import { displayWeight, getWeekdayIndex, todayIso, WEEKDAY_SHORT } from '../utils/format';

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

  const workingSetsCount = useMemo(() => {
    if (!selectedDay || selectedDay.is_rest_day) return 0;
    return selectedDay.exercises
      .filter((e) => !e.is_warmup)
      .reduce((acc, e) => acc + (e.target_sets || 3), 0);
  }, [selectedDay]);

  const estimatedMinutes = useMemo(() => {
    if (!selectedDay || selectedDay.is_rest_day) return 0;
    const totalSets = selectedDay.exercises.reduce((acc, e) => acc + (e.target_sets || 3), 0);
    return Math.max(20, Math.round(totalSets * 2.8));
  }, [selectedDay]);

  const groupedExercises = useMemo(() => {
    if (!selectedDay) return [];
    const groups: Array<{ label: string; items: RoutineExercise[] }> = [];
    for (const ex of selectedDay.exercises) {
      const label = (ex.section_label || (ex.is_warmup ? 'Warm-up' : 'Main')).toUpperCase();
      const existing = groups.find((g) => g.label === label);
      if (existing) existing.items.push(ex);
      else groups.push({ label, items: [ex] });
    }
    return groups;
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

  const formattedDate = new Date()
    .toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    .toUpperCase();

  return (
    <div className="mx-auto max-w-lg px-4 pb-44 safe-top">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium tracking-wider text-textSecondary">{formattedDate}</p>
          <h1 className="mt-0.5 text-[28px] font-bold leading-tight tracking-tight text-textPrimary">
            {selectedWeekday === todayWeekday ? "Today's Workout" : WEEKDAY_SHORT[selectedWeekday] + ' Workout'}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/routine')}
            aria-label="Open routine"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary transition hover:bg-elevated"
          >
            <CalendarDays className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label="Open settings"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary transition hover:bg-elevated"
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
          const dayObj = activeRoutine?.days.find((d) => d.weekday === w.weekday);
          const isRest = dayObj?.is_rest_day;
          return (
            <button
              key={w.iso}
              type="button"
              onClick={() => setSelectedWeekday(w.weekday)}
              className={`flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border transition ${
                isSelected
                  ? 'border-accent bg-accent/10'
                  : 'border-borderSubtle bg-surface'
              }`}
            >
              <span
                className={`text-[11px] font-medium ${
                  isSelected || isToday ? 'text-accent' : 'text-textSecondary'
                }`}
              >
                {WEEKDAY_SHORT[w.weekday]}
              </span>
              <span
                className={`tabular-nums text-[15px] font-bold ${
                  isRest && !isSelected ? 'text-textSecondary' : 'text-textPrimary'
                }`}
              >
                {w.dayNum}
              </span>
              {isDone || (isToday && isSelected) ? (
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              ) : isRest ? (
                <span className="h-0.5 w-2 rounded-full bg-borderSubtle" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-transparent" />
              )}
            </button>
          );
        })}
      </div>

      {/* Subtle Inline Resume Session Card */}
      {activeSession && (
        <button
          type="button"
          onClick={() => navigate(`/workout/${activeSession.id}`)}
          className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-accent/35 bg-surface px-4 py-3 text-left transition hover:bg-elevated"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-textPrimary">
                {activeSession.name}
              </p>
              <p className="text-xs text-textSecondary">
                In progress ·{' '}
                {activeSession.exercises.reduce(
                  (acc, ex) => acc + ex.sets.filter((s) => s.is_completed).length,
                  0
                )}{' '}
                sets logged
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent">
            Resume <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      {/* Workout Summary Card */}
      {!activeRoutine ? (
        <div className="mt-5 rounded-card border border-borderSubtle bg-surface p-6 text-center">
          <p className="text-sm text-textSecondary">No routine set up yet.</p>
          <button
            type="button"
            onClick={() => navigate('/onboarding')}
            className="mt-4 inline-flex min-h-[46px] items-center justify-center rounded-xl bg-accent px-6 text-sm font-bold text-bg"
          >
            Set Up Routine
          </button>
        </div>
      ) : !selectedDay || selectedDay.is_rest_day ? (
        <div className="mt-5 rounded-card border border-borderSubtle bg-surface p-6 text-center">
          <h2 className="text-xl font-bold text-textPrimary">Rest Day</h2>
          <p className="mt-1.5 text-sm text-textSecondary">Recovery builds strength.</p>
        </div>
      ) : (
        <>
          <div className="mt-5 rounded-card border border-borderSubtle bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-xl font-bold leading-snug text-textPrimary">{selectedDay.name}</h2>
              <span className="shrink-0 text-xs font-semibold text-accent">Est. {estimatedMinutes} min</span>
            </div>
            <p className="mt-1 text-sm text-textSecondary">
              {selectedDay.exercises.length} exercises · {workingSetsCount} working sets
            </p>
            <div className="mt-4 flex items-center justify-between gap-3">
              <span className="text-xs text-textSecondary">
                {completedThisWeek} of {plannedWorkoutsCount} workouts completed this week
              </span>
              <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-elevated">
                <div
                  className="h-full rounded-full bg-accent transition-all"
                  style={{
                    width: `${plannedWorkoutsCount > 0 ? Math.min(100, (completedThisWeek / plannedWorkoutsCount) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          </div>

          {/* Grouped Exercise Cards */}
          <div className="mt-6 space-y-5">
            {groupedExercises.map((group) => (
              <div key={group.label}>
                <p className="mb-2 px-0.5 text-[11px] font-semibold uppercase tracking-wider text-textSecondary">
                  {group.label}
                </p>
                <div className="overflow-hidden rounded-card border border-borderSubtle bg-surface divide-y divide-borderSubtle">
                  {group.items.map((ex, idx) => {
                    const prev = previousByExerciseId.get(ex.exercise_id);
                    const topSet = prev?.sets.find((s) => s.is_completed && s.set_type === 'working');
                    return (
                      <button
                        key={ex.id || idx}
                        type="button"
                        onClick={() => navigate(`/progress?exerciseId=${ex.exercise_id}`)}
                        className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-elevated/50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-semibold text-textPrimary">
                            {ex.exercise_name || 'Exercise'}
                          </p>
                          <p className="mt-0.5 text-xs text-textSecondary">
                            {ex.target_sets} sets × {ex.target_min_reps ?? 8}–{ex.target_max_reps ?? 12} reps
                            {topSet && topSet.weight_kg !== null
                              ? ` · Last ${displayWeight(topSet.weight_kg, unit)} ${unit} × ${topSet.reps ?? 0}`
                              : ''}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-textSecondary" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Fixed Primary CTA Above Bottom Nav */}
      <div className="fixed bottom-[calc(58px+env(safe-area-inset-bottom,0px))] left-0 right-0 z-30 bg-gradient-to-t from-bg via-bg/95 to-transparent px-4 pb-3 pt-4">
        <div className="mx-auto max-w-lg">
          <button
            type="button"
            disabled={starting}
            onClick={() =>
              selectedDay && !selectedDay.is_rest_day
                ? startWorkout(selectedDay)
                : startWorkout(null, 'Custom Workout')
            }
            className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-bg shadow-lg transition hover:brightness-105 disabled:opacity-60"
          >
            <Play className="h-4 w-4 fill-current" />
            {selectedDay && !selectedDay.is_rest_day ? 'Start Workout' : 'Start Custom Workout'}
          </button>
        </div>
      </div>
    </div>
  );
}
