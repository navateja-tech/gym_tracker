import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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

type RangeKey = '7d' | '30d' | '90d' | '180d' | '365d' | 'all';

const RANGES: Array<{ key: RangeKey; label: string; days?: number }> = [
  { key: '7d', label: '7D', days: 7 },
  { key: '30d', label: '30D', days: 30 },
  { key: '90d', label: '3M', days: 90 },
  { key: '180d', label: '6M', days: 180 },
  { key: '365d', label: '1Y', days: 365 },
  { key: 'all', label: 'All' },
];

export function ProgressPage() {
  const [params, setParams] = useSearchParams();
  const { user, sessions } = useAppStore();
  const unit = user?.preferences?.unit_system || 'kg';
  const [range, setRange] = useState<RangeKey>('90d');
  const selectedExerciseId = params.get('exerciseId') || '';

  const completed = useMemo(() => {
    const def = RANGES.find((r) => r.key === range);
    const cutoff = def?.days ? new Date(Date.now() - def.days * 86400000).toISOString().slice(0, 10) : '';
    return sessions
      .filter((s) => s.status === 'completed' && (!cutoff || s.workout_date >= cutoff))
      .sort((a, b) => a.workout_date.localeCompare(b.workout_date));
  }, [sessions, range]);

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
    return Array.from(map.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [sessions]);

  const stats = useMemo(() => {
    let sets = 0;
    let reps = 0;
    let volumeKg = 0;
    let durSum = 0;
    let durCount = 0;
    const muscleMap = new Map<string, number>();

    for (const s of completed) {
      volumeKg += calculateSessionVolumeKg(s);
      if (s.duration_seconds) {
        durSum += s.duration_seconds;
        durCount += 1;
      }
      for (const we of s.exercises) {
        if (we.is_warmup) continue;
        for (const st of we.sets) {
          if (!st.is_completed || st.set_type === 'warmup') continue;
          sets += 1;
          reps += st.reps || 0;
          const m = (we.primary_muscle_snapshot || 'other').replace(/_/g, ' ');
          muscleMap.set(m, (muscleMap.get(m) || 0) + 1);
        }
      }
    }

    const muscles = Array.from(muscleMap.entries())
      .map(([muscle, workingSets]) => ({ muscle, workingSets }))
      .sort((a, b) => b.workingSets - a.workingSets)
      .slice(0, 8);

    return {
      workouts: completed.length,
      sets,
      reps,
      volumeKg,
      avgDuration: durCount > 0 ? Math.round(durSum / durCount) : 0,
      muscles,
    };
  }, [completed]);

  const exerciseSeries = useMemo(() => {
    if (!selectedExerciseId) return [];
    const pts: Array<{ date: string; maxWeight: number; volume: number; est1rm: number | null }> = [];
    for (const s of completed) {
      const we = s.exercises.find((x) => x.exercise_id === selectedExerciseId);
      if (!we) continue;
      const working = we.sets.filter((st) => st.is_completed && st.set_type !== 'warmup');
      if (working.length === 0) continue;
      const maxW = Math.max(...working.map((st) => st.weight_kg ?? 0));
      const vol = working.reduce((acc, st) => {
        const mult = we.weight_convention_snapshot === 'per_hand' ? 2 : 1;
        return acc + (st.weight_kg ?? 0) * mult * (st.reps ?? 0);
      }, 0);
      const best1rm = Math.max(
        ...working.map((st) => estimate1RM(st.weight_kg ?? 0, st.reps ?? 0) ?? 0)
      );
      pts.push({
        date: formatDateShort(s.workout_date),
        maxWeight: fromKg(maxW, unit) ?? 0,
        volume: Math.round(fromKg(vol, unit) ?? 0),
        est1rm: best1rm > 0 ? fromKg(best1rm, unit) : null,
      });
    }
    return pts;
  }, [completed, selectedExerciseId, unit]);

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 pt-4 safe-top">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-textPrimary">Progress</h1>
      </div>

      {/* Timeframe Filter */}
      <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setRange(r.key)}
            className={`min-h-[34px] shrink-0 rounded-full border px-3 text-xs font-medium ${
              range === r.key
                ? 'border-accent bg-accent/15 text-accent'
                : 'border-borderSubtle bg-surface text-textSecondary'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Summary Stats */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-card border border-borderSubtle bg-surface p-3.5">
          <p className="text-xs text-textSecondary">Completed Workouts</p>
          <p className="mt-1 tabular-nums text-2xl font-bold text-textPrimary">{stats.workouts}</p>
        </div>
        <div className="rounded-card border border-borderSubtle bg-surface p-3.5">
          <p className="text-xs text-textSecondary">Total Volume ({unit})</p>
          <p className="mt-1 tabular-nums text-2xl font-bold text-accent">
            {displayWeight(stats.volumeKg, unit)}
          </p>
        </div>
        <div className="rounded-card border border-borderSubtle bg-surface p-3.5">
          <p className="text-xs text-textSecondary">Working Sets</p>
          <p className="mt-1 tabular-nums text-2xl font-bold text-textPrimary">{stats.sets}</p>
        </div>
        <div className="rounded-card border border-borderSubtle bg-surface p-3.5">
          <p className="text-xs text-textSecondary">Avg Duration</p>
          <p className="mt-1 tabular-nums text-2xl font-bold text-textPrimary">
            {formatDuration(stats.avgDuration)}
          </p>
        </div>
      </div>

      {/* Exercise Progress Selector */}
      <div className="mt-5 rounded-card border border-borderSubtle bg-surface p-4">
        <h2 className="text-sm font-semibold text-textPrimary">Exercise Progress</h2>
        <select
          value={selectedExerciseId}
          onChange={(e) => {
            const next = e.target.value;
            if (next) setParams({ exerciseId: next });
            else setParams({});
          }}
          className="mt-2.5 min-h-[44px] w-full rounded-xl border border-borderSubtle bg-elevated px-3 text-sm text-textPrimary"
        >
          <option value="">Select an exercise…</option>
          {recordedExercises.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}
            </option>
          ))}
        </select>

        {selectedExerciseId && exerciseSeries.length === 0 && (
          <p className="py-8 text-center text-xs text-textSecondary">
            No completed sessions for this exercise in the selected range.
          </p>
        )}

        {selectedExerciseId && exerciseSeries.length > 0 && (
          <div className="mt-4 space-y-5">
            <div>
              <p className="mb-2 text-xs text-textSecondary">Max Working Weight ({unit})</p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={exerciseSeries}>
                    <CartesianGrid stroke="#2A303A" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="#94A3B8" fontSize={11} />
                    <YAxis stroke="#94A3B8" fontSize={11} width={38} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#181C22', borderColor: '#2A303A', borderRadius: 10 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="maxWeight"
                      name={`Max (${unit})`}
                      stroke="#34D399"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#34D399' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs text-textSecondary">
                Estimated 1RM ({unit}) — Epley estimate
              </p>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={exerciseSeries}>
                    <CartesianGrid stroke="#2A303A" strokeDasharray="3 3" />
                    <XAxis dataKey="date" stroke="#94A3B8" fontSize={11} />
                    <YAxis stroke="#94A3B8" fontSize={11} width={38} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#181C22', borderColor: '#2A303A', borderRadius: 10 }}
                    />
                    <Bar dataKey="est1rm" name={`Est 1RM (${unit})`} fill="#34D399" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Muscle Distribution */}
      <div className="mt-5 rounded-card border border-borderSubtle bg-surface p-4">
        <h2 className="text-sm font-semibold text-textPrimary">Muscle Group Distribution (Working Sets)</h2>
        {stats.muscles.length === 0 ? (
          <p className="py-6 text-center text-xs text-textSecondary">Complete a workout to see real analytics.</p>
        ) : (
          <div className="mt-3 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.muscles} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid stroke="#2A303A" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" stroke="#94A3B8" fontSize={11} />
                <YAxis type="category" dataKey="muscle" stroke="#94A3B8" fontSize={11} width={88} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#181C22', borderColor: '#2A303A', borderRadius: 10 }}
                />
                <Bar dataKey="workingSets" name="Sets" fill="#34D399" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
