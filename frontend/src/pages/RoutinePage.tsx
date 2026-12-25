import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ExercisePickerModal } from '../components/ExercisePickerModal';
import { apiRequest } from '../services/api';
import { useAppStore } from '../stores/appStore';
import { Exercise, Routine, RoutineDay, RoutineExercise } from '../types';
import { WEEKDAY_NAMES, WEEKDAY_SHORT } from '../utils/format';

export function RoutinePage() {
  const { routines, setRoutines } = useAppStore();
  const [selectedRoutineId, setSelectedRoutineId] = useState<string | null>(
    () => routines.find((r) => r.is_active)?.id || routines[0]?.id || null
  );
  const [selectedWeekday, setSelectedWeekday] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [applyToLinked, setApplyToLinked] = useState(false);
  const [newRoutineName, setNewRoutineName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2200);
  };

  const activeRoutine = useMemo(
    () => routines.find((r) => r.id === selectedRoutineId) || routines[0] || null,
    [routines, selectedRoutineId]
  );

  const currentDay: RoutineDay | null = useMemo(() => {
    if (!activeRoutine) return null;
    return activeRoutine.days.find((d) => d.weekday === selectedWeekday) || null;
  }, [activeRoutine, selectedWeekday]);

  const replaceRoutineInState = (updated: Routine) => {
    const next = routines.map((r) =>
      r.id === updated.id
        ? updated
        : updated.is_active
        ? { ...r, is_active: false }
        : r
    );
    if (!next.some((r) => r.id === updated.id)) next.unshift(updated);
    setRoutines(next);
    setSelectedRoutineId(updated.id);
  };

  const handleLoadPredefined = async () => {
    setSaving(true);
    try {
      const r = await apiRequest<Routine>('/api/v1/routines/load-predefined', { method: 'POST' });
      replaceRoutineInState(r);
      showToast('Loaded My 6-Day Gym Split');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoutineName.trim()) return;
    setSaving(true);
    try {
      const r = await apiRequest<Routine>('/api/v1/routines', {
        method: 'POST',
        body: JSON.stringify({
          name: newRoutineName.trim(),
          is_active: true,
          days: WEEKDAY_NAMES.map((name, weekday) => ({
            weekday,
            name: weekday === 6 ? 'Rest Day' : name,
            is_rest_day: weekday === 6,
            exercises: [],
          })),
        }),
      });
      replaceRoutineInState(r);
      setNewRoutineName('');
      setShowCreateForm(false);
      showToast('Routine created');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async () => {
    if (!activeRoutine) return;
    const copy = await apiRequest<Routine>(`/api/v1/routines/${activeRoutine.id}/duplicate`, {
      method: 'POST',
    });
    setRoutines([copy, ...routines]);
    setSelectedRoutineId(copy.id);
    showToast('Routine duplicated');
  };

  const handleActivate = async () => {
    if (!activeRoutine) return;
    const updated = await apiRequest<Routine>(`/api/v1/routines/${activeRoutine.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: true }),
    });
    replaceRoutineInState(updated);
    showToast('Activated routine');
  };

  const handleDeleteRoutine = async () => {
    if (!activeRoutine) return;
    if (!window.confirm(`Delete "${activeRoutine.name}"? Completed workout history will NOT be affected.`)) return;
    await apiRequest(`/api/v1/routines/${activeRoutine.id}`, { method: 'DELETE' });
    const remaining = routines.filter((r) => r.id !== activeRoutine.id);
    setRoutines(remaining);
    setSelectedRoutineId(remaining[0]?.id || null);
    showToast('Routine deleted');
  };

  const saveDay = async (day: RoutineDay) => {
    if (!activeRoutine) return;
    setSaving(true);
    try {
      const updated = await apiRequest<Routine>(
        `/api/v1/routines/${activeRoutine.id}/days/${day.weekday}?apply_to_linked=${applyToLinked ? 'true' : 'false'}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            weekday: day.weekday,
            name: day.name,
            is_rest_day: day.is_rest_day,
            notes: day.notes,
            exercises: day.exercises.map((ex, idx) => ({
              exercise_id: ex.exercise_id,
              order_index: idx,
              section_label: ex.section_label || 'Main',
              is_warmup: ex.is_warmup,
              target_sets: ex.target_sets,
              target_min_reps: ex.target_min_reps,
              target_max_reps: ex.target_max_reps,
              rest_seconds: ex.rest_seconds,
              weight_increment_kg: ex.weight_increment_kg,
              superset_group: ex.superset_group || null,
              notes: ex.notes || '',
              alternative_exercise_ids: ex.alternative_exercise_ids || [],
            })),
          }),
        }
      );
      replaceRoutineInState(updated);
      showToast(applyToLinked && day.linked_day_id ? 'Saved both matching days' : 'Day saved');
    } finally {
      setSaving(false);
    }
  };

  const handleAddExercise = async (ex: Exercise) => {
    if (!currentDay) return;
    const newItem: RoutineExercise = {
      id: crypto.randomUUID(),
      exercise_id: ex.id,
      exercise_name: ex.name,
      primary_muscle_id: ex.primary_muscle_id,
      equipment_id: ex.equipment_id,
      tracking_type: ex.tracking_type,
      order_index: currentDay.exercises.length,
      section_label: 'Main',
      is_warmup: false,
      target_sets: 3,
      target_min_reps: 8,
      target_max_reps: 12,
      rest_seconds: 90,
      weight_increment_kg: 2.5,
      notes: '',
      alternative_exercise_ids: [],
    };
    await saveDay({
      ...currentDay,
      is_rest_day: false,
      exercises: [...currentDay.exercises, newItem],
    });
  };

  const moveExercise = async (idx: number, dir: -1 | 1) => {
    if (!currentDay) return;
    const target = idx + dir;
    if (target < 0 || target >= currentDay.exercises.length) return;
    const copy = [...currentDay.exercises];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    await saveDay({ ...currentDay, exercises: copy });
  };

  const updateExerciseField = async (idx: number, patch: Partial<RoutineExercise>) => {
    if (!currentDay) return;
    const copy = currentDay.exercises.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    await saveDay({ ...currentDay, exercises: copy });
  };

  const removeExercise = async (idx: number) => {
    if (!currentDay) return;
    const copy = currentDay.exercises.filter((_, i) => i !== idx);
    await saveDay({ ...currentDay, exercises: copy });
  };

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 pt-4 safe-top">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-textPrimary">Routines</h1>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleLoadPredefined}
            disabled={saving}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-full border border-borderSubtle bg-surface px-3 text-xs font-medium text-accent"
          >
            <Sparkles className="h-3.5 w-3.5" /> 6-Day Split
          </button>
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-accent px-3 text-xs font-semibold text-bg"
          >
            <Plus className="h-4 w-4" /> New
          </button>
        </div>
      </div>

      {toast && (
        <div className="mt-3 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-xs font-medium text-accent">
          {toast}
        </div>
      )}

      {showCreateForm && (
        <form onSubmit={handleCreateRoutine} className="mt-4 flex gap-2">
          <input
            value={newRoutineName}
            onChange={(e) => setNewRoutineName(e.target.value)}
            placeholder="Routine name (e.g. Upper / Lower)"
            className="min-h-[44px] flex-1 rounded-xl border border-borderSubtle bg-surface px-3 text-sm text-textPrimary outline-none focus:border-accent"
            required
          />
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-accent px-4 text-sm font-semibold text-bg"
          >
            Create
          </button>
        </form>
      )}

      {routines.length === 0 ? (
        <div className="mt-8 rounded-card border border-borderSubtle bg-surface p-6 text-center">
          <p className="text-sm text-textSecondary">No routines yet. Load your predefined 6-day split or create a new one.</p>
          <button
            type="button"
            onClick={handleLoadPredefined}
            className="mt-4 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-bg"
          >
            <Sparkles className="h-4 w-4" /> Load My 6-Day Gym Split
          </button>
        </div>
      ) : (
        <>
          {/* Routine Selector */}
          <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
            {routines.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setSelectedRoutineId(r.id)}
                className={`min-h-[38px] shrink-0 rounded-full border px-3.5 text-xs font-medium ${
                  activeRoutine?.id === r.id
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-borderSubtle bg-surface text-textSecondary'
                }`}
              >
                {r.name}
                {r.is_active ? ' • Active' : ''}
              </button>
            ))}
          </div>

          {activeRoutine && (
            <div className="mt-3 flex flex-wrap gap-2">
              {!activeRoutine.is_active && (
                <button
                  type="button"
                  onClick={handleActivate}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-accent/40 bg-accent/10 px-2.5 text-xs font-medium text-accent"
                >
                  <Check className="h-3.5 w-3.5" /> Set Active
                </button>
              )}
              <button
                type="button"
                onClick={handleDuplicate}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-borderSubtle bg-surface px-2.5 text-xs text-textPrimary"
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate
              </button>
              <button
                type="button"
                onClick={handleDeleteRoutine}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-danger/30 bg-danger/10 px-2.5 text-xs text-danger"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
            </div>
          )}

          {/* Day Selector */}
          <div className="mt-4 grid grid-cols-7 gap-1">
            {WEEKDAY_SHORT.map((label, weekday) => (
              <button
                key={label}
                type="button"
                onClick={() => setSelectedWeekday(weekday)}
                className={`min-h-[40px] rounded-lg border text-xs font-semibold ${
                  selectedWeekday === weekday
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-borderSubtle bg-surface text-textSecondary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {currentDay && (
            <div className="mt-4 space-y-3 rounded-card border border-borderSubtle bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <input
                  value={currentDay.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    if (!activeRoutine) return;
                    const updated = {
                      ...activeRoutine,
                      days: activeRoutine.days.map((d) => (d.weekday === currentDay.weekday ? { ...d, name } : d)),
                    };
                    setRoutines(routines.map((r) => (r.id === updated.id ? updated : r)));
                  }}
                  onBlur={() => saveDay(currentDay)}
                  className="min-h-[40px] flex-1 rounded-lg border border-borderSubtle bg-elevated px-3 text-sm font-semibold text-textPrimary outline-none focus:border-accent"
                />
                <label className="flex shrink-0 items-center gap-1.5 text-xs text-textSecondary">
                  <input
                    type="checkbox"
                    checked={currentDay.is_rest_day}
                    onChange={(e) => saveDay({ ...currentDay, is_rest_day: e.target.checked })}
                    className="accent-accent"
                  />
                  Rest
                </label>
              </div>

              {currentDay.linked_day_id && (
                <label className="flex items-center gap-2 text-xs text-textSecondary">
                  <input
                    type="checkbox"
                    checked={applyToLinked}
                    onChange={(e) => setApplyToLinked(e.target.checked)}
                    className="accent-accent"
                  />
                  Apply edits to matching paired day (e.g. Mon ↔ Fri)
                </label>
              )}

              {!currentDay.is_rest_day && (
                <>
                  <div className="divide-y divide-borderSubtle">
                    {currentDay.exercises.map((ex, idx) => (
                      <div key={ex.id || idx} className="py-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-textPrimary">
                              {ex.exercise_name || 'Exercise'}
                            </p>
                            <p className="text-[11px] text-textSecondary">
                              {ex.section_label}
                              {ex.is_warmup ? ' • Warm-up' : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveExercise(idx, -1)}
                              aria-label="Move up"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-textSecondary"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveExercise(idx, 1)}
                              aria-label="Move down"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-borderSubtle bg-elevated text-textSecondary"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeExercise(idx)}
                              aria-label="Remove exercise"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-danger/30 bg-danger/10 text-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-2.5 grid grid-cols-4 gap-2 text-xs">
                          <div>
                            <label className="text-[10px] text-textSecondary">Sets</label>
                            <input
                              type="number"
                              inputMode="numeric"
                              defaultValue={ex.target_sets}
                              onBlur={(e) => updateExerciseField(idx, { target_sets: Math.max(1, Number(e.target.value) || 3) })}
                              className="mt-0.5 min-h-[34px] w-full rounded-lg border border-borderSubtle bg-elevated px-2 tabular-nums text-textPrimary"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-textSecondary">Min</label>
                            <input
                              type="number"
                              inputMode="numeric"
                              defaultValue={ex.target_min_reps ?? 8}
                              onBlur={(e) => updateExerciseField(idx, { target_min_reps: Number(e.target.value) || 8 })}
                              className="mt-0.5 min-h-[34px] w-full rounded-lg border border-borderSubtle bg-elevated px-2 tabular-nums text-textPrimary"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-textSecondary">Max</label>
                            <input
                              type="number"
                              inputMode="numeric"
                              defaultValue={ex.target_max_reps ?? 12}
                              onBlur={(e) => updateExerciseField(idx, { target_max_reps: Number(e.target.value) || 12 })}
                              className="mt-0.5 min-h-[34px] w-full rounded-lg border border-borderSubtle bg-elevated px-2 tabular-nums text-textPrimary"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-textSecondary">Rest (s)</label>
                            <input
                              type="number"
                              inputMode="numeric"
                              defaultValue={ex.rest_seconds}
                              onBlur={(e) => updateExerciseField(idx, { rest_seconds: Number(e.target.value) || 90 })}
                              className="mt-0.5 min-h-[34px] w-full rounded-lg border border-borderSubtle bg-elevated px-2 tabular-nums text-textPrimary"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-accent/50 bg-accent/5 text-sm font-medium text-accent"
                  >
                    <Plus className="h-4 w-4" /> Add Exercise
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}

      <ExercisePickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handleAddExercise}
        title={`Add to ${WEEKDAY_NAMES[selectedWeekday]}`}
      />
    </div>
  );
}
