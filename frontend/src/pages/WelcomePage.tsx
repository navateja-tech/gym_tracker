import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Dumbbell } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { getWeekdayIndex, WEEKDAY_NAMES } from '../utils/format';

export const WELCOME_SEEN_KEY = 'gym_tracker_welcome_seen';

export function WelcomePage() {
  const navigate = useNavigate();
  const { routines, sessions } = useAppStore();

  const todayWeekday = getWeekdayIndex();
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
      return `${y}-${m}-${day}`;
    });
  }, []);

  const completedDates = useMemo(
    () => new Set(sessions.filter((s) => s.status === 'completed').map((s) => s.workout_date)),
    [sessions]
  );

  const todayIso = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  const todayDone = completedDates.has(todayIso);

  const nextWorkout = useMemo(() => {
    if (!activeRoutine) return null;
    for (let offset = 0; offset < 7; offset++) {
      const weekday = (todayWeekday + offset) % 7;
      const dayObj = activeRoutine.days.find((d) => d.weekday === weekday);
      if (!dayObj || dayObj.is_rest_day) continue;
      if (offset === 0 && todayDone) continue;
      return { day: dayObj, offset, weekday };
    }
    return null;
  }, [activeRoutine, todayWeekday, todayDone]);

  const completedThisWeek = weekDates.filter((iso) => completedDates.has(iso)).length;
  const plannedCount = activeRoutine ? activeRoutine.days.filter((d) => !d.is_rest_day).length : 0;

  const workingSetsCount = useMemo(() => {
    if (!nextWorkout) return 0;
    return nextWorkout.day.exercises
      .filter((e) => !e.is_warmup)
      .reduce((acc, e) => acc + (e.target_sets || 3), 0);
  }, [nextWorkout]);

  const estimatedMinutes = useMemo(() => {
    if (!nextWorkout) return 0;
    const totalSets = nextWorkout.day.exercises.reduce((acc, e) => acc + (e.target_sets || 3), 0);
    return Math.max(20, Math.round(totalSets * 2.8));
  }, [nextWorkout]);

  const upNextLabel = useMemo(() => {
    if (!nextWorkout) return `UP NEXT · ${WEEKDAY_NAMES[todayWeekday].toUpperCase()}`;
    if (nextWorkout.offset === 0) return `UP NEXT · TODAY (${WEEKDAY_NAMES[nextWorkout.weekday].toUpperCase()})`;
    if (nextWorkout.offset === 1) return `UP NEXT · TOMORROW (${WEEKDAY_NAMES[nextWorkout.weekday].toUpperCase()})`;
    return `UP NEXT · ${WEEKDAY_NAMES[nextWorkout.weekday].toUpperCase()}`;
  }, [nextWorkout, todayWeekday]);

  const handleGetStarted = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    navigate('/', { replace: true });
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-bg">
      {/* Aesthetic dark gym background (uses custom welcome-gym-bg.jpg if present, falls back to SVG) */}
      <img
        src="/welcome-gym-bg.jpg"
        alt=""
        aria-hidden="true"
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallback) {
            img.dataset.fallback = '1';
            img.src = '/welcome-gym-bg.svg';
          }
        }}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center select-none"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-bg/25 via-bg/55 to-bg/95"
      />

      <div className="relative z-10 mx-auto flex min-h-[100dvh] max-w-lg flex-col justify-between px-5 safe-top safe-bottom-bar">
        {/* Brand mark */}
        <div className="flex items-center gap-3 pt-1">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/25 bg-surface/80 text-accent backdrop-blur-md">
            <Dumbbell className="h-5 w-5" />
          </div>
          <span className="text-[19px] font-bold tracking-tight text-textPrimary">Liftly</span>
        </div>

        {/* Main welcome copy + today preview */}
        <div className="mt-auto pb-8 pt-24">
          <h1 className="text-[36px] font-bold leading-[1.12] tracking-tight text-textPrimary">
            Let&apos;s start your
            <br />
            gym workout
          </h1>
          <p className="mt-3.5 text-[15px] leading-relaxed text-textSecondary">
            Log sets, track progressive overload, and time your rest between sets—all with one hand.
          </p>

          {/* Dynamic Up Next Workout Split Card */}
          <div className="mt-7 rounded-2xl border border-borderSubtle/90 bg-surface/85 p-5 backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                {upNextLabel}
              </span>
              {nextWorkout && (
                <span className="text-xs font-medium text-textSecondary">Est. {estimatedMinutes} min</span>
              )}
            </div>

            {!activeRoutine ? (
              <div className="mt-3">
                <p className="text-lg font-bold text-textPrimary">Ready when you are</p>
                <p className="mt-1 text-sm text-textSecondary">
                  Load your 6-day split or create a custom routine inside.
                </p>
              </div>
            ) : !nextWorkout ? (
              <div className="mt-3">
                <p className="text-lg font-bold text-textPrimary">All Rest Days</p>
                <p className="mt-1 text-sm text-textSecondary">
                  Add exercises to a routine day or start a custom session.
                </p>
              </div>
            ) : (
              <>
                <div className="mt-3">
                  <p className="text-xl font-bold leading-snug text-textPrimary">{nextWorkout.day.name}</p>
                  <p className="mt-1 text-sm text-textSecondary">
                    {nextWorkout.day.exercises.length} exercises · {workingSetsCount} working sets
                  </p>
                </div>

                {nextWorkout.day.exercises.length > 0 && (
                  <p className="mt-2 truncate text-xs text-textSecondary/90">
                    {nextWorkout.day.exercises
                      .filter((ex) => !ex.is_warmup)
                      .slice(0, 2)
                      .map((ex) => ex.exercise_name || 'Exercise')
                      .join(', ')}
                    {nextWorkout.day.exercises.filter((ex) => !ex.is_warmup).length > 2
                      ? ` + ${nextWorkout.day.exercises.filter((ex) => !ex.is_warmup).length - 2} more`
                      : ''}
                  </p>
                )}
              </>
            )}

            {activeRoutine && (
              <div className="mt-3.5 flex items-center justify-between border-t border-borderSubtle pt-3 text-xs text-textSecondary">
                <span className="truncate pr-2">{activeRoutine.name}</span>
                <span className="shrink-0 tabular-nums font-medium">
                  {completedThisWeek} / {plannedCount} this week
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Primary CTA */}
        <button
          type="button"
          onClick={handleGetStarted}
          className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-bg shadow-lg transition hover:brightness-105"
        >
          <span>Get Started</span>
          <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}
