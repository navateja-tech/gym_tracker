import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import {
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

type MetricKey = 'weight' | 'reps' | 'volume' | 'e1rm' | 'sets';
type RangeKey = '30d' | '90d' | '180d' | '365d' | 'all';

const METRICS: Array<{ key: MetricKey; label: string }> = [
  { key: 'weight', label: 'Weight' },
  { key: 'reps', label: 'Reps' },
  { key: 'volume', label: 'Volume' },
  { key: 'e1rm', label: 'Est. 1RM' },
  { key: 'sets', label: 'Sets' },
];

const RANGES: Array<{ key: RangeKey; label: string; days?: number }> = [
  { key: '30d', label: '1M', days: 30 },
  { key: '90d', label: '3M', days: 90 },
  { key: '180d', label: '6M', days: 180 },
  { key: '365d', label: '1Y', days: 365 },
  { key: 'all', label: 'All' },
];

export function ProgressPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { user, sessions } = useAppStore();
  const unit = user?.preferences?.unit_system || 'kg';
  const [metric, setMetric] = useState<MetricKey>('weight');
  const [range, setRange] = useState<RangeKey>('30d');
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
  const selectedExerciseName =
    recordedExercises.find((e) => e.id === selectedExerciseId)?.name || 'Progress';

  const completed = useMemo(() => {
    const def = RANGES.find((r) => r.key === range);
    const cutoff = def?.days
      ? new Date(Date.now() - def.days * 86400000).toISOString().slice(0, 10)
      : '';
    return sessions
      .filter((s) => s.status === 'completed' && (!cutoff || s.workout_date >= cutoff))
      .sort((a, b) => a.workout_date.localeCompare(b.workout_date));
  }, [sessions, range]);

  const series = useMemo(() => {
    if (!selectedExerciseId) return [];
    const pts: Array<{
      sessionId: string;
      rawDate: string;
      date: string;
      weight: number;
      reps: number;
      volume: number;
      e1rm: number;
      sets: number;
      topReps: number;
      workingSets: Array<{ weightKg: number | null; reps: number | null }>;
    }> = [];

    for (const s of completed) {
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
        weight: fromKg(maxW, unit) ?? 0,
        reps: bestReps,
        volume: Math.round(fromKg(vol, unit) ?? 0),
        e1rm: fromKg(best1rm, unit) ?? 0,
        sets: working.length,
        topReps: topSet.reps ?? 0,
        workingSets: working.map((st) => ({ weightKg: st.weight_kg, reps: st.reps })),
      });
    }
    return pts;
  }, [completed, selectedExerciseId, unit]);

  const latest = series[series.length - 1];
  const first = series[0];
  const bestVal = series.length ? Math.max(...series.map((p) => p[metric])) : 0;
  const deltaVal = latest && first ? Math.round((latest[metric] - first[metric]) * 10) / 10 : 0;
  const metricSuffix = metric === 'weight' || metric === 'volume' || metric === 'e1rm' ? ` ${unit}` : '';

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 safe-top">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="truncate text-center text-[17px] font-bold text-textPrimary">
          {selectedExerciseName}
        </h1>
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary">
          <BarChart3 className="h-5 w-5" />
        </div>
      </div>

      {recordedExercises.length > 1 && (
        <select
          value={selectedExerciseId}
          onChange={(e) => setParams({ exerciseId: e.target.value })}
          aria-label="Select exercise"
          className="mt-3 min-h-[42px] w-full rounded-xl border border-borderSubtle bg-surface px-3 text-sm font-medium text-textPrimary outline-none focus:border-accent"
        >
          {recordedExercises.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}
            </option>
          ))}
        </select>
      )}

      {/* Metric Pills */}
      <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {METRICS.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => setMetric(m.key)}
            className={`min-h-[36px] shrink-0 rounded-full px-4 text-xs font-semibold transition ${
              metric === m.key
                ? 'bg-accent text-bg'
                : 'border border-borderSubtle bg-surface text-textSecondary'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Main Chart Card */}
      <div className="mt-4 rounded-card border border-borderSubtle bg-surface p-4">
        <div className="grid grid-cols-5 rounded-xl bg-bg p-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`min-h-[32px] rounded-lg text-xs font-semibold transition ${
                range === r.key
                  ? 'border border-borderSubtle bg-surface text-textPrimary'
                  : 'text-textSecondary'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>

        {latest ? (
          <div className="mt-4 flex items-start justify-between">
            <div>
              <p className="text-xs text-textSecondary">{latest.date} · Latest</p>
              <p className="mt-0.5 tabular-nums text-[22px] font-bold text-textPrimary">
                {latest[metric]}
                {metricSuffix}
                {metric === 'weight' ? ` × ${latest.topReps}` : ''}
              </p>
            </div>
            {series.length >= 2 && (
              <span
                className={`text-sm font-semibold tabular-nums ${
                  deltaVal >= 0 ? 'text-accent' : 'text-danger'
                }`}
              >
                {deltaVal >= 0 ? '+' : ''}
                {deltaVal}
                {metricSuffix}
              </span>
            )}
          </div>
        ) : (
          <p className="py-10 text-center text-xs text-textSecondary">
            Complete a workout with this exercise to see real progress charts.
          </p>
        )}

        {series.length > 0 && (
          <div className="mt-3 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 10, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#2A303A" vertical={false} />
                <XAxis dataKey="date" stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#94A3B8" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#181C22',
                    borderColor: '#2A303A',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey={metric}
                  stroke="#34D399"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#0F1115', stroke: '#34D399', strokeWidth: 2 }}
                  activeDot={{ r: 6, fill: '#34D399' }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* 3 Compact Stat Cards */}
      {latest && (
        <div className="mt-4 grid grid-cols-3 gap-2.5">
          <div className="rounded-card border border-borderSubtle bg-surface p-3">
            <p className="text-[11px] text-textSecondary">Personal Best</p>
            <p className="mt-1 tabular-nums text-[17px] font-bold text-textPrimary">
              {bestVal}
              {metricSuffix}
            </p>
          </div>
          <div className="rounded-card border border-borderSubtle bg-surface p-3">
            <p className="text-[11px] text-textSecondary">Latest</p>
            <p className="mt-1 tabular-nums text-[17px] font-bold text-textPrimary">
              {metric === 'weight' ? `${latest.weight} × ${latest.topReps}` : `${latest[metric]}${metricSuffix}`}
            </p>
          </div>
          <div className="rounded-card border border-borderSubtle bg-surface p-3">
            <p className="text-[11px] text-textSecondary">Change</p>
            <p
              className={`mt-1 tabular-nums text-[17px] font-bold ${
                deltaVal >= 0 ? 'text-accent' : 'text-danger'
              }`}
            >
              {deltaVal >= 0 ? '+' : ''}
              {deltaVal}
              {metricSuffix}
            </p>
          </div>
        </div>
      )}

      {/* Session History */}
      {series.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-3 text-lg font-bold text-textPrimary">Session History</h2>
          <div className="space-y-2.5">
            {[...series].reverse().map((pt) => {
              const isPr = pt[metric] === bestVal && bestVal > 0;
              const isOpen = expandedSessionId === null ? pt.sessionId === latest?.sessionId : expandedSessionId === pt.sessionId;
              return (
                <div key={pt.sessionId} className="overflow-hidden rounded-card border border-borderSubtle bg-surface">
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
