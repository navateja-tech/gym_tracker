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

  const todayDay = useMemo(() => {
    if (!activeRoutine) return null;
    return activeRoutine.days.find((d) => d.weekday === todayWeekday) || null;
  }, [activeRoutine, todayWeekday]);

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

  const completedThisWeek = weekDates.filter((iso) => completedDates.has(iso)).length;
  const plannedCount = activeRoutine ? activeRoutine.days.filter((d) => !d.is_rest_day).length : 0;

  const workingSetsCount = useMemo(() => {
    if (!todayDay || todayDay.is_rest_day) return 0;
    return todayDay.exercises
      .filter((e) => !e.is_warmup)
      .reduce((acc, e) => acc + (e.target_sets || 3), 0);
  }, [todayDay]);

  const estimatedMinutes = useMemo(() => {
    if (!todayDay || todayDay.is_rest_day) return 0;
    const totalSets = todayDay.exercises.reduce((acc, e) => acc + (e.target_sets || 3), 0);
    return Math.max(20, Math.round(totalSets * 2.8));
  }, [todayDay]);

  const handleGetStarted = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    navigate('/', { replace: true });
  };

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-lg flex-col justify-between bg-bg px-5 safe-top safe-bottom-bar">
      {/* Brand mark */}
      <div className="flex items-center gap-3 pt-1">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-accent">
          <Dumbbell className="h-5 w-5" />
        </div>
        <span className="text-[19px] font-bold tracking-tight text-textPrimary">Liftly</span>
      </div>

      {/* Main welcome copy + today preview */}
      <div className="my-auto py-8">
        <h1 className="text-[36px] font-bold leading-[1.12] tracking-tight text-textPrimary">
          Let&apos;s start your
          <br />
          gym workout
        </h1>
        <p className="mt-3.5 text-[15px] leading-relaxed text-textSecondary">
          Log sets, track progressive overload, and time your rest between sets—all with one hand.
        </p>

        {/* Up Next preview card */}
        <div className="mt-7 rounded-2xl border border-borderSubtle bg-surface p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
              Up Next · {WEEKDAY_NAMES[todayWeekday].toUpperCase()}
            </span>
            {todayDay && !todayDay.is_rest_day && (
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
          ) : !todayDay || todayDay.is_rest_day ? (
            <div className="mt-3">
              <p className="text-lg font-bold text-textPrimary">Rest Day</p>
              <p className="mt-1 text-sm text-textSecondary">
                Take it easy or start a custom session anytime.
              </p>
            </div>
          ) : (
            <div className="mt-3">
              <p className="text-xl font-bold leading-snug text-textPrimary">{todayDay.name}</p>
              <p className="mt-1 text-sm text-textSecondary">
                {todayDay.exercises.length} exercises · {workingSetsCount} working sets
              </p>
            </div>
          )}

          {activeRoutine && (
            <div className="mt-4 flex items-center justify-between border-t border-borderSubtle pt-3.5 text-xs text-textSecondary">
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
        className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-accent text-[15px] font-bold text-bg transition hover:brightness-105"
      >
        <span>Get Started</span>
        <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
      </button>
    </div>
  );
}
