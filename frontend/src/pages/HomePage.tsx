import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Moon,
  Plus,
  Settings,
  Timer,
} from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { useTimerStore } from '../stores/timerStore';
import { apiRequest } from '../services/api';
import { db, scopedKey } from '../services/db';
import { enqueueSyncOperation, runSyncCycle } from '../services/sync';
import { RoutineDay, WorkoutExercise, WorkoutSession } from '../types';
import { formatDateShort, todayIso } from '../utils/format';

const SINGLE_LETTER_DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const REST_DONE_PREFIX = 'gym_tracker_rest_done_dates_v1:';

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMondayOfWeek(base: Date, weekOffset: number): Date {
  const diffToMon = (base.getDay() + 6) % 7;
  const mon = new Date(base.getFullYear(), base.getMonth(), base.getDate() - diffToMon + weekOffset * 7);
  return mon;
}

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

  const todayIsoStr = todayIso();
  const [selectedIso, setSelectedIso] = useState(todayIsoStr);
  const [starting, setStarting] = useState(false);

  // Persist user-marked rest days locally (counts as Done day on calendar)
  const restStorageKey = `${REST_DONE_PREFIX}${user?.id || 'local'}`;
  const [markedRestDates, setMarkedRestDates] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(restStorageKey);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(restStorageKey);
      setMarkedRestDates(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      setMarkedRestDates([]);
    }
  }, [restStorageKey]);

  const toggleRestDone = (iso: string) => {
    setMarkedRestDates((prev) => {
      const next = prev.includes(iso) ? prev.filter((d) => d !== iso) : [...prev, iso];
      try {
        localStorage.setItem(restStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const activeRoutine = useMemo(
    () => routines.find((r) => r.is_active && !r.is_archived) || routines.find((r) => !r.is_archived) || null,
    [routines]
  );

  // Slidable calendar: 6 past weeks + current week + 1 next week (8 weeks total)
  const CURRENT_WEEK_INDEX = 6;
  const weeks = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 8 }, (_, i) => {
      const offset = i - CURRENT_WEEK_INDEX;
      const mon = getMondayOfWeek(now, offset);
      const days = Array.from({ length: 7 }, (_, dIdx) => {
        const d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + dIdx);
        return {
          weekday: dIdx,
          iso: toIsoDate(d),
          dayNum: d.getDate(),
          dateObj: d,
        };
      });
      const label = days[3].dateObj.toLocaleDateString(undefined, {
        month: 'short',
        year: 'numeric',
      });
      return { index: i, label, days };
    });
  }, []);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const [visibleWeekIndex, setVisibleWeekIndex] = useState(CURRENT_WEEK_INDEX);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollLeft = CURRENT_WEEK_INDEX * el.clientWidth;
  }, []);

  const handleScrollWeek = () => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== visibleWeekIndex && idx >= 0 && idx < weeks.length) {
      setVisibleWeekIndex(idx);
    }
  };

  const scrollToWeek = (targetIdx: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(weeks.length - 1, targetIdx));
    el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
    setVisibleWeekIndex(clamped);
  };

  const selectedDateLabel = useMemo(() => {
    const d = new Date(`${selectedIso}T00:00:00`);
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }, [selectedIso]);

  const completedWorkoutDates = useMemo(
    () => new Set(sessions.filter((s) => s.status === 'completed').map((s) => s.workout_date)),
    [sessions]
  );

  const restDateSet = useMemo(() => new Set(markedRestDates), [markedRestDates]);
  const selectedIsWorkoutDone = completedWorkoutDates.has(selectedIso);
  const selectedIsMarkedRest = restDateSet.has(selectedIso);
  const selectedIsDone = selectedIsWorkoutDone || selectedIsMarkedRest;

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

  const splitCards = useMemo(() => {
    if (!activeRoutine) return { workouts: [] as RoutineDay[] };
    const seen = new Set<string>();
    const workouts: RoutineDay[] = [];
    for (const day of activeRoutine.days) {
      if (day.is_rest_day) continue;
      const key = day.name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      workouts.push(day);
    }
    return { workouts };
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
        workout_date: selectedIso,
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
            className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textSecondary transition-transform active:scale-95"
          >
            <CalendarDays className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label="Open settings"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textSecondary transition-transform active:scale-95"
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleOpenTimer}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-borderSubtle bg-surface px-4 text-sm font-semibold text-textPrimary transition-transform active:scale-95"
        >
          <Timer className="h-4 w-4 text-accent" />
          <span>Timer</span>
        </button>
      </div>

      {/* Slidable Weekly Calendar Card */}
      <div className="mt-4 rounded-2xl border border-borderSubtle bg-surface p-4">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollToWeek(visibleWeekIndex - 1)}
              disabled={visibleWeekIndex === 0}
              aria-label="Previous week"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-textSecondary disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-semibold text-textPrimary">
              {weeks[visibleWeekIndex]?.label}
            </span>
            <button
              type="button"
              onClick={() => scrollToWeek(visibleWeekIndex + 1)}
              disabled={visibleWeekIndex === weeks.length - 1}
              aria-label="Next week"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-textSecondary disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-textSecondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent" /> Done
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-danger" /> Missed
            </span>
          </div>
        </div>

        <div
          ref={scrollerRef}
          onScroll={handleScrollWeek}
          className="mt-3 flex snap-x snap-mandatory overflow-x-auto scroll-smooth"
          style={{ scrollbarWidth: 'none' }}
        >
          {weeks.map((week) => (
            <div key={week.index} className="grid w-full shrink-0 snap-center grid-cols-7 gap-1">
              {week.days.map((w) => {
                const isSelected = w.iso === selectedIso;
                const isDone = completedWorkoutDates.has(w.iso) || restDateSet.has(w.iso);
                const isPastOrToday = w.iso <= todayIsoStr;
                return (
                  <button
                    key={w.iso}
                    type="button"
                    onClick={() => setSelectedIso(w.iso)}
                    className={`flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-xl border transition-colors ${
                      isSelected ? 'border-accent bg-accent/10' : 'border-transparent'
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
                        isDone ? 'bg-accent' : isPastOrToday ? 'bg-danger' : 'bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Subtle Resume Active Workout Card */}
      {activeSession && (
        <button
          type="button"
          onClick={() => navigate(`/workout/${activeSession.id}`)}
          className="mt-4 flex w-full items-center justify-between gap-3 rounded-2xl border border-electric/50 bg-electric/10 px-4 py-3 text-left transition-transform active:scale-[0.99]"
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
          <span className="text-xs text-textSecondary">{selectedDateLabel}</span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border border-borderSubtle bg-surface px-3 py-1 text-[11px] font-semibold ${
            selectedIsDone ? 'text-accent' : 'text-textPrimary'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${selectedIsDone ? 'bg-accent' : 'bg-danger'}`} />
          {selectedIsWorkoutDone ? 'Done' : selectedIsMarkedRest ? 'Rest · Done' : 'Not Done'}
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
                  className="flex min-h-[76px] w-full items-center justify-between gap-3 rounded-2xl border border-borderSubtle bg-surface px-5 py-4 text-left transition-transform active:scale-[0.99] disabled:opacity-60"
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

            {/* Rest Day Toggle Card (marks selected date as Done) */}
            <button
              type="button"
              onClick={() => toggleRestDone(selectedIso)}
              className={`flex min-h-[74px] w-full items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-left transition-colors active:scale-[0.99] ${
                selectedIsMarkedRest
                  ? 'border-accent/50 bg-accent/10'
                  : 'border-borderSubtle bg-surface/70'
              }`}
            >
              <div>
                <p
                  className={`text-[16px] font-semibold ${
                    selectedIsMarkedRest ? 'text-accent' : 'text-textPrimary'
                  }`}
                >
                  {selectedIsMarkedRest ? 'Rest Day Logged' : 'Mark as Rest Day'}
                </p>
                <p className="mt-0.5 text-[13px] text-textSecondary">
                  {selectedIsMarkedRest
                    ? `${selectedDateLabel} counts as workout done`
                    : 'Tap to count this day as recovery / done'}
                </p>
              </div>
              {selectedIsMarkedRest ? (
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-bg">
                  <Check className="h-4 w-4" strokeWidth={3} />
                </span>
              ) : (
                <Moon className="h-5 w-5 shrink-0 text-textSecondary" />
              )}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => navigate('/routine')}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl border border-borderSubtle bg-surface text-[15px] font-semibold text-textPrimary transition-transform active:scale-[0.99]"
        >
          <Plus className="h-4 w-4 text-textPrimary" />
          <span>Create Routine / Split</span>
        </button>
      </div>
    </div>
  );
}
