import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppStore } from '../stores/appStore';
import { displayWeight, formatDateShort, fromKg } from '../utils/format';
import { estimate1RM } from '../utils/progression';

type ChartTab = 'max' | 'volume';
type Timeframe = 'weekly' | 'monthly';

export function ProgressPage() {
  const [params, setParams] = useSearchParams();
  const { user, sessions } = useAppStore();
  const unit = user?.preferences?.unit_system || 'kg';
  const [timeframe, setTimeframe] = useState<Timeframe>('weekly');
  const [chartTab, setChartTab] = useState<ChartTab>('max');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  const recordedExercises = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sessions) {
      if (s.status !== 'completed') continue;
      for (const we of s.exercises) {
        if (!we.is_warmup && we.sets.some((st) => st.is_completed && st.set_type !== 'warmup')) {
          map.set(we.exercise_id, we.exercise_name_snapshot);
        }
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [sessions]);

  const selectedExerciseId = params.get('exerciseId') || recordedExercises[0]?.id || '';

  const completed = useMemo(() => {
    const days = timeframe === 'weekly' ? 60 : 365;
    const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    return sessions
      .filter((s) => s.status === 'completed' && s.workout_date >= cutoff)
      .sort((a, b) => a.workout_date.localeCompare(b.workout_date));
  }, [sessions, timeframe]);

  const series = useMemo(() => {
    if (!selectedExerciseId) return [];
    const pts: Array<{
      sessionId: string;
      label: string;
      date: string;
      topWeight: number;
      e1rm: number;
      volume: number;
      topReps: number;
      workingSets: Array<{ weightKg: number | null; reps: number | null }>;
    }> = [];

    let idx = 1;
    for (const s of completed) {
      const we = s.exercises.find((x) => x.exercise_id === selectedExerciseId);
      if (!we) continue;
      const working = we.sets.filter((st) => st.is_completed && st.set_type !== 'warmup');
      if (working.length === 0) continue;
      const topSet = working.reduce((best, cur) =>
        (cur.weight_kg ?? 0) > (best.weight_kg ?? 0) ? cur : best
      );
      const maxW = topSet.weight_kg ?? 0;
      const vol = working.reduce((acc, st) => {
        const mult = we.weight_convention_snapshot === 'per_hand' ? 2 : 1;
        return acc + (st.weight_kg ?? 0) * mult * (st.reps ?? 0);
      }, 0);
      const best1rm = Math.max(
        ...working.map((st) => estimate1RM(st.weight_kg ?? 0, st.reps ?? 0) ?? 0)
      );

      pts.push({
        sessionId: s.id,
        label: timeframe === 'weekly' ? `W${idx}` : formatDateShort(s.workout_date),
        date: formatDateShort(s.workout_date),
        topWeight: fromKg(maxW, unit) ?? 0,
        e1rm: fromKg(best1rm, unit) ?? 0,
        volume: Math.round(fromKg(vol, unit) ?? 0),
        topReps: topSet.reps ?? 0,
        workingSets: working.map((st) => ({ weightKg: st.weight_kg, reps: st.reps })),
      });
      idx += 1;
    }
    return pts;
  }, [completed, selectedExerciseId, unit, timeframe]);

  const latest = series[series.length - 1];
  const first = series[0];
  const topWeightBest = series.length ? Math.max(...series.map((p) => p.topWeight)) : 0;
  const bestMax1rm = series.length ? Math.max(...series.map((p) => p.e1rm)) : 0;
  const delta1rm = latest && first ? Math.round((latest.e1rm - first.e1rm) * 10) / 10 : 0;
  const deltaPct = first && first.e1rm > 0 ? Math.round((delta1rm / first.e1rm) * 1000) / 10 : 0;
  const totalWorkoutsCount = useMemo(
    () => sessions.filter((s) => s.status === 'completed').length,
    [sessions]
  );

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 safe-top">
      {/* Header + Weekly / Monthly Toggle */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[28px] font-bold tracking-tight text-textPrimary">Progress</h1>
        <div className="inline-flex rounded-full border border-borderSubtle bg-surface p-0.5">
          {(['weekly', 'monthly'] as Timeframe[]).map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`min-h-[32px] rounded-full px-3.5 text-xs font-semibold capitalize transition ${
                timeframe === tf ? 'bg-elevated text-accent' : 'text-textSecondary'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      {/* Exercise Selector Dropdown */}
      {recordedExercises.length > 0 && (
        <div className="relative mt-3.5 inline-block max-w-full">
          <select
            value={selectedExerciseId}
            onChange={(e) => setParams({ exerciseId: e.target.value })}
            aria-label="Select exercise"
            className="min-h-[40px] appearance-none rounded-full border border-borderSubtle bg-surface pl-4 pr-9 text-sm font-semibold text-textPrimary outline-none focus:border-accent"
          >
            {recordedExercises.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-textSecondary" />
        </div>
      )}

      {/* Segmented Toggle: Max Lift (Est. 1RM) | Total Lifted (Volume) */}
      <div className="mt-4 grid grid-cols-2 rounded-2xl border border-borderSubtle bg-surface p-1">
        <button
          type="button"
          onClick={() => setChartTab('max')}
          className={`min-h-[40px] rounded-xl text-sm font-semibold transition ${
            chartTab === 'max' ? 'bg-bg text-accent' : 'text-textSecondary'
          }`}
        >
          Max Lift
        </button>
        <button
          type="button"
          onClick={() => setChartTab('volume')}
          className={`min-h-[40px] rounded-xl text-sm font-semibold transition ${
            chartTab === 'volume' ? 'bg-bg text-accent' : 'text-textSecondary'
          }`}
        >
          Total Lifted
        </button>
      </div>

      {/* Line Chart Card (Electric Blue) */}
      {chartTab === 'max' && (
        <div className="mt-4 rounded-2xl border border-borderSubtle bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-textPrimary">
              Max Lift ({timeframe === 'weekly' ? 'Weekly' : 'Monthly'})
            </h2>
            {series.length >= 2 && (
              <span
                className={`tabular-nums text-xs font-semibold ${
                  delta1rm >= 0 ? 'text-accent' : 'text-danger'
                }`}
              >
                {delta1rm >= 0 ? '+' : ''}
                {delta1rm} {unit} ({deltaPct >= 0 ? '+' : ''}
                {deltaPct}%)
              </span>
            )}
          </div>

          {series.length === 0 ? (
            <p className="py-12 text-center text-xs text-textSecondary">
              Complete a workout with this exercise to see progress charts.
            </p>
          ) : (
            <div className="mt-4 h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#27272A" vertical={false} />
                  <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#141417',
                      borderColor: '#27272A',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="e1rm"
                    name={`Est. 1RM (${unit})`}
                    stroke="#3B82F6"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#3B82F6', stroke: '#3B82F6' }}
                    activeDot={{ r: 6, fill: '#10B981', stroke: '#10B981' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* 3 Stat Tiles */}
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-borderSubtle bg-surface p-3.5">
          <p className="text-[11px] text-textSecondary">Top Weight</p>
          <p className="mt-1 tabular-nums text-[17px] font-bold text-textPrimary">
            {topWeightBest} {unit}
          </p>
        </div>
        <div className="rounded-2xl border border-borderSubtle bg-surface p-3.5">
          <p className="text-[11px] text-textSecondary">Best Max</p>
          <p className="mt-1 tabular-nums text-[17px] font-bold text-accent">
            {bestMax1rm} {unit}
          </p>
        </div>
        <div className="rounded-2xl border border-borderSubtle bg-surface p-3.5">
          <p className="text-[11px] text-textSecondary">Workouts</p>
          <p className="mt-1 tabular-nums text-[17px] font-bold text-textPrimary">
            {totalWorkoutsCount}
          </p>
        </div>
      </div>

      {/* Bar Chart Card (Emerald) */}
      <div className="mt-4 rounded-2xl border border-borderSubtle bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-textPrimary">Total Lifted ({unit})</h2>
          {latest && (
            <span className="tabular-nums text-xs text-textSecondary">
              Latest: {latest.volume.toLocaleString()} {unit}
            </span>
          )}
        </div>

        {series.length === 0 ? (
          <p className="py-10 text-center text-xs text-textSecondary">
            Log sets to see volume trends.
          </p>
        ) : (
          <div className="mt-4 h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 8, right: 6, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="#27272A" vertical={false} />
                <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} hide />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#141417',
                    borderColor: '#27272A',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="volume" name={`Volume (${unit})`} fill="#10B981" radius={[8, 8, 4, 4]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Expandable Session History */}
      {series.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-3 text-base font-bold text-textPrimary">Session History</h2>
          <div className="space-y-2.5">
            {[...series].reverse().map((pt) => {
              const isPr = pt.e1rm === bestMax1rm && bestMax1rm > 0;
              const isOpen =
                expandedSessionId === null
                  ? pt.sessionId === latest?.sessionId
                  : expandedSessionId === pt.sessionId;
              return (
                <div key={pt.sessionId} className="overflow-hidden rounded-2xl border border-borderSubtle bg-surface">
                  <button
                    type="button"
                    onClick={() => setExpandedSessionId(isOpen ? '' : pt.sessionId)}
                    className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-[15px] font-bold text-textPrimary">{pt.date}</span>
                      {isPr && (
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-bold text-accent">
                          PR
                        </span>
                      )}
                    </div>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 text-textSecondary" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-textSecondary" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-borderSubtle border-t border-borderSubtle px-4">
                      {pt.workingSets.map((ws, i) => (
                        <div key={i} className="flex items-center justify-between py-2.5 text-sm">
                          <span className="text-textSecondary">Set {i + 1}</span>
                          <span className="tabular-nums font-semibold text-textPrimary">
                            {ws.weightKg !== null ? `${displayWeight(ws.weightKg, unit)} ${unit} × ` : ''}
                            {ws.reps ?? 0}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
