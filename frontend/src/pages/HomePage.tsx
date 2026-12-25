import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronRight, Moon, Plus, Settings, Timer } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useTimerStore } from '../stores/timerStore';
import { apiRequest } from '../services/api';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { RoutineDay, WorkoutExercise, WorkoutSession } from '../types';
import { formatDateShort, getWeekdayIndex, todayIso } from '../utils/format';

const SINGLE_LETTER_DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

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
  const timer = useTimerStore();

  const todayWeekday = getWeekdayIndex();
  const [selectedWeekday, setSelectedWeekday] = useState(todayWeekday);
  const [starting, setStarting] = useState(false);

  const activeRoutine = useMemo(
    () => routines.find((r) => r.is_active && !r.is_archived) || routines.find((r) => !r.is_archived) || null,
    [routines]
  );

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

  const currentMonthYear = useMemo(
    () => new Date().toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
    []
  );

  const todayDateStr = useMemo(
    () => new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    []
  );

  const completedDates = useMemo(
    () => new Set(sessions.filter((s) => s.status === 'completed').map((s) => s.workout_date)),
    [sessions]
  );

  const todayIsoStr = todayIso();
  const selectedIso = weekDates[selectedWeekday]?.iso || todayIsoStr;
  const selectedIsDone = completedDates.has(selectedIso);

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

  const lastCompletedByDay = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sessions) {
      if (s.status !== 'completed') continue;
      if (s.routine_day_id && !map.has(s.routine_day_id)) {
        map.set(s.routine_day_id, s.workout_date);
      }
      const key = s.name.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, s.workout_date);
      }
    }
    return map;
  }, [sessions]);

  // Unique split cards matching Stitch reference (deduplicates repeated paired days like Mon/Fri)
  const splitCards = useMemo(() => {
    if (!activeRoutine) return { workouts: [] as RoutineDay[], restDay: null as RoutineDay | null };
    const seen = new Set<string>();
    const workouts: RoutineDay[] = [];
    let restDay: RoutineDay | null = null;
    for (const day of activeRoutine.days) {
      if (day.is_rest_day) {
        if (!restDay) restDay = day;
        continue;
      }
      const key = day.name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      workouts.push(day);
    }
    return { workouts, restDay };
  }, [activeRoutine]);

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
      await enqueueSyncOperation(
        user.id,
        'workout_session',
        session.id,
        'upsert',
        0,
        session as unknown as Record<string, unknown>
      );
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

  const handleOpenTimer = () => {
    if (timer.isRunning) {
      timer.setExpanded(true);
    } else {
      timer.start({
        seconds: user?.preferences?.default_rest_seconds || 90,
        exerciseName: activeSession?.name || 'Rest Timer',
        expand: true,
      });
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 safe-top">
      {/* Top Utility Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/routine')}
            aria-label="Edit routines"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textSecondary transition hover:bg-elevated hover:text-textPrimary"
          >
            <CalendarDays className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label="Open settings"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textSecondary transition hover:bg-elevated hover:text-textPrimary"
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenTimer}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-borderSubtle bg-surface px-4 text-sm font-semibold text-textPrimary transition hover:bg-elevated"
        >
          <Timer className="h-4 w-4 text-accent" />
          <span>Timer</span>
        </button>
      </div>

      {/* Weekly Calendar Card */}
      <div className="mt-4 rounded-2xl border border-borderSubtle bg-surface p-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-textSecondary">{currentMonthYear}</span>
          <div className="flex items-center gap-3 text-[11px] text-textSecondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent" /> Done
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-danger" /> Not done
            </span>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-7 gap-1">
          {weekDates.map((w) => {
            const isSelected = w.weekday === selectedWeekday;
            const isPastOrToday = w.iso <= todayIsoStr;
            const isDone = completedDates.has(w.iso);
            const dayObj = activeRoutine?.days.find((d) => d.weekday === w.weekday);
            const isRest = dayObj?.is_rest_day;
            const showDot = isDone || (!isRest && w.iso <= todayIsoStr) || (w.iso === selectedIso && !isRest);
            return (
              <button
                key={w.iso}
                type="button"
                onClick={() => setSelectedWeekday(w.weekday)}
                className={`flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-xl border transition ${
                  isSelected
                    ? 'border-accent bg-accent/10'
                    : 'border-transparent hover:bg-elevated/50'
                }`}
              >
                <span
                  className={`text-[11px] font-semibold ${
                    isSelected ? 'text-accent' : 'text-textSecondary'
                  }`}
                >
                  {SINGLE_LETTER_DAYS[w.weekday]}
                </span>
                <span
                  className={`tabular-nums text-[15px] font-bold ${
                    isPastOrToday || isSelected ? 'text-textPrimary' : 'text-textSecondary'
                  }`}
                >
                  {w.dayNum}
                </span>
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    !showDot
                      ? 'bg-transparent'
                      : isDone
                      ? 'bg-accent'
                      : 'bg-danger'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle Resume Active Workout Card */}
      {activeSession && (
        <button
          type="button"
          onClick={() => navigate(`/workout/${activeSession.id}`)}
          className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-electric/50 bg-electric/10 px-4 py-3 text-left transition hover:bg-electric/15"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-electric" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-textPrimary">{activeSession.name}</p>
              <p className="text-xs tabular-nums text-textSecondary">
                In progress ·{' '}
                {activeSession.exercises.reduce(
                  (acc, ex) => acc + ex.sets.filter((s) => s.is_completed).length,
                  0
                )}{' '}
                sets logged
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-electric/20 px-3 py-1 text-xs font-semibold text-electric">
            Resume <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </button>
      )}

      {/* Section Header */}
      <div className="mt-5 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-[22px] font-bold tracking-tight text-textPrimary">Choose Split</h1>
          <span className="text-xs text-textSecondary">{todayDateStr}</span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border border-borderSubtle bg-surface px-3 py-1 text-[11px] font-semibold ${
            selectedIsDone ? 'text-accent' : 'text-textPrimary'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${selectedIsDone ? 'bg-accent' : 'bg-danger'}`} />
          {selectedIsDone ? 'Done' : 'Not Done'}
        </span>
      </div>

      {/* Split Cards */}
      <div className="mt-3.5 space-y-3">
        {!activeRoutine ? (
          <div className="rounded-2xl border border-borderSubtle bg-surface p-6 text-center">
            <p className="text-sm text-textSecondary">No routine set up yet.</p>
            <button
              type="button"
              onClick={() => navigate('/onboarding')}
              className="mt-4 inline-flex min-h-[46px] items-center justify-center rounded-xl bg-accent px-6 text-sm font-bold text-bg"
            >
              Set Up Routine
            </button>
          </div>
        ) : (
          <>
            {splitCards.workouts.map((day) => {
              const workingCount = day.exercises.filter((e) => !e.is_warmup).length || day.exercises.length;
              const lastDate =
                lastCompletedByDay.get(day.id) ||
                lastCompletedByDay.get(day.name.trim().toLowerCase());
              return (
                <button
                  key={day.id}
                  type="button"
                  disabled={starting}
                  onClick={() => startWorkout(day)}
                  className="flex min-h-[78px] w-full items-center justify-between gap-3 rounded-2xl border border-borderSubtle bg-surface px-5 py-4 text-left transition hover:bg-elevated active:scale-[0.99] disabled:opacity-60"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[17px] font-bold text-textPrimary">{day.name}</p>
                    <p className="mt-1 tabular-nums text-[13px] text-textSecondary">
                      {workingCount} exercise{workingCount === 1 ? '' : 's'}
                      {lastDate ? ` · Last completed ${formatDateShort(lastDate)}` : ' · Ready to start'}
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-accent" strokeWidth={2.2} />
                </button>
              );
            })}

            {splitCards.restDay && (
              <div className="flex min-h-[74px] w-full items-center justify-between gap-3 rounded-2xl border border-borderSubtle bg-surface/70 px-5 py-4">
                <div>
                  <p className="text-[16px] font-semibold text-textSecondary">Rest Day</p>
                  <p className="mt-0.5 text-[13px] text-textSecondary/70">Active recovery &amp; mobility</p>
                </div>
                <Moon className="h-5 w-5 shrink-0 text-textSecondary/70" />
              </div>
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => navigate('/routine')}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl border border-borderSubtle bg-surface text-[15px] font-semibold text-textPrimary transition hover:bg-elevated"
        >
          <Plus className="h-4 w-4 text-textPrimary" />
          <span>Create Routine / Split</span>
        </button>
      </div>
    </div>
  );
}
