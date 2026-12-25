import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronUp, TrendingUp, Trophy } from 'lucide-react';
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
import { displayWeight, formatDateShort, formatDuration, fromKg } from '../utils/format';
import { calculateSessionVolumeKg, estimate1RM } from '../utils/progression';

type ViewMode = 'exercise' | 'overview';
type RangeKey = '30d' | '90d' | '180d' | 'all';
type MetricKey = 'e1rm' | 'topWeight' | 'volume' | 'bestReps';

const RANGES: Array<{ key: RangeKey; label: string; days?: number }> = [
  { key: '30d', label: '1M', days: 30 },
  { key: '90d', label: '3M', days: 90 },
  { key: '180d', label: '6M', days: 180 },
  { key: 'all', label: 'All' },
];

const METRICS: Array<{ key: MetricKey; label: string }> = [
  { key: 'e1rm', label: 'Est. 1RM' },
  { key: 'topWeight', label: 'Max Weight' },
  { key: 'volume', label: 'Volume' },
  { key: 'bestReps', label: 'Best Reps' },
];

function formatMuscleLabel(m: string): string {
  const clean = (m || 'other').replace(/_/g, ' ');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function weekKeyOf(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  const diff = (d.getDay() + 6) % 7;
  const mon = new Date(d);
  mon.setDate(d.getDate() - diff);
  return formatDateShort(
    `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`
  );
}

export function ProgressPage() {
  const [params, setParams] = useSearchParams();
  const { user, sessions } = useAppStore();
  const unit = user?.preferences?.unit_system || 'kg';

  const [viewMode, setViewMode] = useState<ViewMode>('exercise');
  const [range, setRange] = useState<RangeKey>('90d');
  const [metric, setMetric] = useState<MetricKey>('e1rm');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);

  const recordedExercises = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const s of sessions) {
      if (s.status !== 'completed') continue;
      for (const we of s.exercises) {
        if (!we.is_warmup && we.sets.some((st) => st.is_completed && st.set_type !== 'warmup')) {
          const cur = map.get(we.exercise_id);
          map.set(we.exercise_id, {
            name: we.exercise_name_snapshot,
            count: (cur?.count || 0) + 1,
          });
        }
      }
    }
    return Array.from(map.entries())
      .map(([id, info]) => ({ id, name: info.name, count: info.count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [sessions]);

  const selectedExerciseId = params.get('exerciseId') || recordedExercises[0]?.id || '';

  const filteredCompleted = useMemo(() => {
    const def = RANGES.find((r) => r.key === range);
    const cutoff = def?.days
      ? new Date(Date.now() - def.days * 86400000).toISOString().slice(0, 10)
      : '';
    return sessions
      .filter((s) => s.status === 'completed' && (!cutoff || s.workout_date >= cutoff))
      .sort((a, b) => a.workout_date.localeCompare(b.workout_date));
  }, [sessions, range]);

  // --- EXERCISE ANALYTICS ---
  const series = useMemo(() => {
    if (!selectedExerciseId) return [];
    const pts: Array<{
      sessionId: string;
      rawDate: string;
      date: string;
      topWeight: number;
      e1rm: number;
      volume: number;
      bestReps: number;
      topReps: number;
      setsCount: number;
      workingSets: Array<{ weightKg: number | null; reps: number | null }>;
    }> = [];

    for (const s of filteredCompleted) {
      const we = s.exercises.find((x) => x.exercise_id === selectedExerciseId);
      if (!we) continue;
      const working = we.sets.filter((st) => st.is_completed && st.set_type !== 'warmup');
      if (working.length === 0) continue;

      const topSet = working.reduce((best, cur) =>
        (cur.weight_kg ?? 0) > (best.weight_kg ?? 0) ? cur : best
      );
      const maxW = topSet.weight_kg ?? 0;
      const bestReps = Math.max(...working.map((st) => st.reps ?? 0));
      const vol = working.reduce((acc, st) => {
        const mult = we.weight_convention_snapshot === 'per_hand' ? 2 : 1;
        return acc + (st.weight_kg ?? 0) * mult * (st.reps ?? 0);
      }, 0);
      const best1rm = Math.max(
        ...working.map((st) => estimate1RM(st.weight_kg ?? 0, st.reps ?? 0) ?? 0)
      );

      pts.push({
        sessionId: s.id,
        rawDate: s.workout_date,
        date: formatDateShort(s.workout_date),
        topWeight: fromKg(maxW, unit) ?? 0,
        e1rm: fromKg(best1rm, unit) ?? 0,
        volume: Math.round(fromKg(vol, unit) ?? 0),
        bestReps,
        topReps: topSet.reps ?? 0,
        setsCount: working.length,
        workingSets: working.map((st) => ({ weightKg: st.weight_kg, reps: st.reps })),
      });
    }
    return pts;
  }, [filteredCompleted, selectedExerciseId, unit]);

  const latest = series[series.length - 1];
  const first = series[0];
  const topWeightBest = series.length ? Math.max(...series.map((p) => p.topWeight)) : 0;
  const bestMax1rm = series.length ? Math.max(...series.map((p) => p.e1rm)) : 0;
  const metricSuffix = metric === 'bestReps' ? ' reps' : ` ${unit}`;
  const metricDelta =
    latest && first ? Math.round((latest[metric] - first[metric]) * 10) / 10 : 0;
  const metricDeltaPct =
    first && first[metric] > 0 ? Math.round((metricDelta / first[metric]) * 1000) / 10 : 0;

  const progressionHint = useMemo(() => {
    if (series.length < 2) return null;
    const prev = series[series.length - 2];
    if (latest.e1rm > prev.e1rm && latest.e1rm === bestMax1rm) {
      return `New Est. 1RM personal best (${latest.e1rm} ${unit})!`;
    }
    if (latest.topWeight > prev.topWeight) {
      return `Weight increased by +${Math.round((latest.topWeight - prev.topWeight) * 10) / 10} ${unit} vs. last session.`;
    }
    if (latest.topWeight === prev.topWeight && latest.bestReps > prev.bestReps) {
      return `Rep PR at the same weight (+${latest.bestReps - prev.bestReps} reps).`;
    }
    if (latest.volume > prev.volume) {
      return `Total volume up +${(latest.volume - prev.volume).toLocaleString()} ${unit} vs. last session.`;
    }
    return null;
  }, [series, latest, bestMax1rm, unit]);

  // --- OVERVIEW ANALYTICS ---
  const overview = useMemo(() => {
    let totalSets = 0;
    let totalVolumeKg = 0;
    let durSum = 0;
    let durCount = 0;
    const muscleMap = new Map<string, number>();
    const weeklyMap = new Map<string, number>();
    const bestByExercise = new Map<
      string,
      { id: string; name: string; weightKg: number; reps: number; date: string }
    >();

    for (const s of filteredCompleted) {
      totalVolumeKg += calculateSessionVolumeKg(s);
      if (s.duration_seconds) {
        durSum += s.duration_seconds;
        durCount += 1;
      }
      const wk = weekKeyOf(s.workout_date);
      weeklyMap.set(wk, (weeklyMap.get(wk) || 0) + 1);

      for (const we of s.exercises) {
        if (we.is_warmup) continue;
        for (const st of we.sets) {
          if (!st.is_completed || st.set_type === 'warmup') continue;
          totalSets += 1;
          const mLabel = formatMuscleLabel(we.primary_muscle_snapshot);
          muscleMap.set(mLabel, (muscleMap.get(mLabel) || 0) + 1);

          if (st.weight_kg !== null && st.weight_kg > 0) {
            const curBest = bestByExercise.get(we.exercise_id);
            if (!curBest || st.weight_kg > curBest.weightKg) {
              bestByExercise.set(we.exercise_id, {
                id: we.exercise_id,
                name: we.exercise_name_snapshot,
                weightKg: st.weight_kg,
                reps: st.reps ?? 0,
                date: s.workout_date,
              });
            }
          }
        }
      }
    }

    const muscles = Array.from(muscleMap.entries())
      .map(([muscle, sets]) => ({ muscle, sets }))
      .sort((a, b) => b.sets - a.sets)
      .slice(0, 7);

    const weeklyFrequency = Array.from(weeklyMap.entries())
      .map(([week, count]) => ({ week, count }))
      .slice(-8);

    const topLifts = Array.from(bestByExercise.values())
      .sort((a, b) => b.weightKg - a.weightKg)
      .slice(0, 6);

    return {
      workouts: filteredCompleted.length,
      totalSets,
      totalVolumeKg,
      avgDuration: durCount > 0 ? Math.round(durSum / durCount) : 0,
      muscles,
      weeklyFrequency,
      topLifts,
    };
  }, [filteredCompleted]);

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 safe-top">
      {/* Header + Range Selector */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[28px] font-bold tracking-tight text-textPrimary">Progress</h1>
        <div className="inline-flex rounded-full border border-borderSubtle bg-surface p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`min-h-[30px] rounded-full px-2.5 text-[11px] font-semibold transition ${
                range === r.key ? 'bg-elevated text-accent' : 'text-textSecondary'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mode Switch: Exercise | Overview */}
      <div className="mt-4 grid grid-cols-2 rounded-2xl border border-borderSubtle bg-surface p-1">
        <button
          type="button"
          onClick={() => setViewMode('exercise')}
          className={`min-h-[38px] rounded-xl text-sm font-semibold transition ${
            viewMode === 'exercise' ? 'bg-bg text-accent' : 'text-textSecondary'
          }`}
        >
          Exercise
        </button>
        <button
          type="button"
          onClick={() => setViewMode('overview')}
          className={`min-h-[38px] rounded-xl text-sm font-semibold transition ${
            viewMode === 'overview' ? 'bg-bg text-accent' : 'text-textSecondary'
          }`}
        >
          Overview
        </button>
      </div>

      {viewMode === 'exercise' ? (
        <>
          {/* Exercise Selector */}
          {recordedExercises.length > 0 && (
            <div className="relative mt-4">
              <select
                value={selectedExerciseId}
                onChange={(e) => {
                  setParams({ exerciseId: e.target.value });
                  setExpandedSessionId(null);
                }}
                aria-label="Select exercise"
                className="min-h-[44px] w-full appearance-none rounded-2xl border border-borderSubtle bg-surface pl-4 pr-10 text-sm font-semibold text-textPrimary outline-none focus:border-accent"
              >
                {recordedExercises.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name} ({ex.count})
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-textSecondary" />
            </div>
          )}

          {/* Metric Filter Pills */}
          <div className="mt-3.5 flex gap-2 overflow-x-auto pb-1">
            {METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setMetric(m.key)}
                className={`min-h-[34px] shrink-0 rounded-full px-3.5 text-xs font-semibold transition ${
                  metric === m.key
                    ? 'bg-electric text-white'
                    : 'border border-borderSubtle bg-surface text-textSecondary'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Progression Hint */}
          {progressionHint && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/10 px-3.5 py-2.5 text-xs font-medium text-accent">
              <TrendingUp className="h-3.5 w-3.5 shrink-0" />
              <span>{progressionHint}</span>
            </div>
          )}

          {/* Main Line Chart Card */}
          <div className="mt-4 rounded-2xl border border-borderSubtle bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-textPrimary">
                {METRICS.find((m) => m.key === metric)?.label}
              </h2>
              {series.length >= 2 && (
                <span
                  className={`tabular-nums text-xs font-semibold ${
                    metricDelta >= 0 ? 'text-accent' : 'text-danger'
                  }`}
                >
                  {metricDelta >= 0 ? '+' : ''}
                  {metricDelta}
                  {metricSuffix}
                  {first[metric] > 0 ? ` (${metricDeltaPct >= 0 ? '+' : ''}${metricDeltaPct}%)` : ''}
                </span>
              )}
            </div>

            {series.length === 0 ? (
              <p className="py-12 text-center text-xs text-textSecondary">
                Complete a workout with this exercise to see real progress data.
              </p>
            ) : (
              <div className="mt-4 h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={series} margin={{ top: 10, right: 10, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="#27272A" vertical={false} />
                    <XAxis
                      dataKey="date"
                      stroke="#94A3B8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      stroke="#94A3B8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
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
                      dataKey={metric}
                      name={METRICS.find((m) => m.key === metric)?.label}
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

          {/* 3 Compact Stat Tiles */}
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border border-borderSubtle bg-surface p-3.5">
              <p className="text-[11px] text-textSecondary">Top Weight</p>
              <p className="mt-1 tabular-nums text-[16px] font-bold text-textPrimary">
                {topWeightBest} {unit}
              </p>
            </div>
            <div className="rounded-2xl border border-borderSubtle bg-surface p-3.5">
              <p className="text-[11px] text-textSecondary">Best 1RM</p>
              <p className="mt-1 tabular-nums text-[16px] font-bold text-accent">
                {bestMax1rm} {unit}
              </p>
            </div>
            <div className="rounded-2xl border border-borderSubtle bg-surface p-3.5">
              <p className="text-[11px] text-textSecondary">Sessions</p>
              <p className="mt-1 tabular-nums text-[16px] font-bold text-textPrimary">
                {series.length}
              </p>
            </div>
          </div>

          {/* Total Lifted Volume Bar Chart */}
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
                    <XAxis
                      dataKey="date"
                      stroke="#94A3B8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis hide />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141417',
                        borderColor: '#27272A',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="volume"
                      name={`Volume (${unit})`}
                      fill="#10B981"
                      radius={[8, 8, 4, 4]}
                    />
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
                    <div
                      key={pt.sessionId}
                      className="overflow-hidden rounded-2xl border border-borderSubtle bg-surface"
                    >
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
                        <div className="flex items-center gap-2.5">
                          <span className="tabular-nums text-xs text-textSecondary">
                            {pt.volume.toLocaleString()} {unit}
                          </span>
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 text-textSecondary" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-textSecondary" />
                          )}
                        </div>
                      </button>

                      {isOpen && (
                        <div className="divide-y divide-borderSubtle border-t border-borderSubtle px-4">
                          {pt.workingSets.map((ws, i) => (
                            <div
                              key={i}
                              className="flex items-center justify-between py-2.5 text-sm"
                            >
                              <span className="text-textSecondary">Set {i + 1}</span>
                              <span className="tabular-nums font-semibold text-textPrimary">
                                {ws.weightKg !== null
                                  ? `${displayWeight(ws.weightKg, unit)} ${unit} × `
                                  : ''}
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
        </>
      ) : (
        /* --- OVERALL TRAINING OVERVIEW --- */
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
              <p className="text-xs text-textSecondary">Workouts</p>
              <p className="mt-1 tabular-nums text-2xl font-bold text-textPrimary">
                {overview.workouts}
              </p>
            </div>
            <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
              <p className="text-xs text-textSecondary">Total Volume</p>
              <p className="mt-1 tabular-nums text-2xl font-bold text-accent">
                {displayWeight(overview.totalVolumeKg, unit)}
                <span className="ml-1 text-xs font-medium text-textSecondary">{unit}</span>
              </p>
            </div>
            <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
              <p className="text-xs text-textSecondary">Working Sets</p>
              <p className="mt-1 tabular-nums text-2xl font-bold text-textPrimary">
                {overview.totalSets}
              </p>
            </div>
            <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
              <p className="text-xs text-textSecondary">Avg Duration</p>
              <p className="mt-1 tabular-nums text-2xl font-bold text-textPrimary">
                {formatDuration(overview.avgDuration)}
              </p>
            </div>
          </div>

          {/* Weekly Frequency */}
          <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
            <h2 className="text-[15px] font-bold text-textPrimary">Weekly Consistency</h2>
            {overview.weeklyFrequency.length === 0 ? (
              <p className="py-8 text-center text-xs text-textSecondary">
                Complete a workout to track weekly consistency.
              </p>
            ) : (
              <div className="mt-4 h-40 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={overview.weeklyFrequency}
                    margin={{ top: 8, right: 6, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#27272A" vertical={false} />
                    <XAxis
                      dataKey="week"
                      stroke="#94A3B8"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis allowDecimals={false} stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141417',
                        borderColor: '#27272A',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="count"
                      name="Workouts"
                      fill="#10B981"
                      radius={[8, 8, 4, 4]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Muscle Group Volume Distribution */}
          <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
            <h2 className="text-[15px] font-bold text-textPrimary">Muscle Group Sets</h2>
            {overview.muscles.length === 0 ? (
              <p className="py-8 text-center text-xs text-textSecondary">
                Log working sets to see muscle distribution.
              </p>
            ) : (
              <div className="mt-4 h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overview.muscles} layout="vertical" margin={{ left: 8, right: 12 }}>
                    <CartesianGrid stroke="#27272A" horizontal={false} />
                    <XAxis type="number" stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis
                      type="category"
                      dataKey="muscle"
                      stroke="#94A3B8"
                      fontSize={11}
                      width={86}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141417',
                        borderColor: '#27272A',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="sets" name="Working sets" fill="#3B82F6" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Top Lifts / PR Leaderboard */}
          {overview.topLifts.length > 0 && (
            <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
              <div className="mb-2 flex items-center gap-2">
                <Trophy className="h-4 w-4 text-accent" />
                <h2 className="text-[15px] font-bold text-textPrimary">Top Lifts</h2>
              </div>
              <div className="divide-y divide-borderSubtle">
                {overview.topLifts.map((lift) => (
                  <button
                    key={lift.id}
                    type="button"
                    onClick={() => {
                      setParams({ exerciseId: lift.id });
                      setViewMode('exercise');
                    }}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 py-2.5 text-left"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-textPrimary">{lift.name}</p>
                      <p className="text-[11px] text-textSecondary">{formatDateShort(lift.date)}</p>
                    </div>
                    <span className="shrink-0 tabular-nums text-sm font-bold text-accent">
                      {displayWeight(lift.weightKg, unit)} {unit} × {lift.reps}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
