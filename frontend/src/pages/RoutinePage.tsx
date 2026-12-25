import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  MoreHorizontal,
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
  const navigate = useNavigate();
  const { routines, setRoutines } = useAppStore();
  const [selectedRoutineId, setSelectedRoutineId] = useState<string | null>(
    () => routines.find((r) => r.is_active)?.id || routines[0]?.id || null
  );
  const [selectedWeekday, setSelectedWeekday] = useState(0);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [applyToLinked, setApplyToLinked] = useState(false);
  const [newRoutineName, setNewRoutineName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2000);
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
    setMenuOpen(false);
    try {
      const r = await apiRequest<Routine>('/api/v1/routines/load-predefined', { method: 'POST' });
      replaceRoutineInState(r);
      showToast('6-Day Split loaded');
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
    setMenuOpen(false);
    const copy = await apiRequest<Routine>(`/api/v1/routines/${activeRoutine.id}/duplicate`, {
      method: 'POST',
    });
    setRoutines([copy, ...routines]);
    setSelectedRoutineId(copy.id);
    showToast('Duplicated');
  };

  const handleActivate = async () => {
    if (!activeRoutine) return;
    setMenuOpen(false);
    const updated = await apiRequest<Routine>(`/api/v1/routines/${activeRoutine.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: true }),
    });
    replaceRoutineInState(updated);
    showToast('Set as active');
  };

  const handleDeleteRoutine = async () => {
    if (!activeRoutine) return;
    setMenuOpen(false);
    if (!window.confirm(`Delete "${activeRoutine.name}"? Past workouts are kept safe.`)) return;
    await apiRequest(`/api/v1/routines/${activeRoutine.id}`, { method: 'DELETE' });
    const remaining = routines.filter((r) => r.id !== activeRoutine.id);
    setRoutines(remaining);
    setSelectedRoutineId(remaining[0]?.id || null);
    showToast('Deleted');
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
      showToast(applyToLinked && day.linked_day_id ? 'Saved both days' : 'Saved');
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
    setExpandedIdx(target);
    await saveDay({ ...currentDay, exercises: copy });
  };

  const updateExerciseField = async (idx: number, patch: Partial<RoutineExercise>) => {
    if (!currentDay) return;
    const copy = currentDay.exercises.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    await saveDay({ ...currentDay, exercises: copy });
  };

  const removeExercise = async (idx: number) => {
    if (!currentDay) return;
    setExpandedIdx(null);
    const copy = currentDay.exercises.filter((_, i) => i !== idx);
    await saveDay({ ...currentDay, exercises: copy });
  };

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 safe-top">
      {/* Minimal Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/')}
            aria-label="Back to Home"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textPrimary"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-2xl font-bold tracking-tight text-textPrimary">Routine</h1>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-accent px-3.5 text-xs font-semibold text-bg"
        >
          <Plus className="h-4 w-4" /> New
        </button>
      </div>

      {toast && (
        <p className="mt-2 text-xs font-medium text-accent">{toast}</p>
      )}

      {showCreateForm && (
        <form onSubmit={handleCreateRoutine} className="mt-3 flex gap-2">
          <input
            value={newRoutineName}
            onChange={(e) => setNewRoutineName(e.target.value)}
            placeholder="Routine name…"
            autoFocus
            className="min-h-[44px] flex-1 rounded-xl border border-borderSubtle bg-surface px-3.5 text-sm text-textPrimary outline-none focus:border-accent"
            required
          />
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-accent px-4 text-sm font-semibold text-bg"
          >
            Save
          </button>
        </form>
      )}

      {routines.length === 0 ? (
        <div className="mt-10 rounded-card border border-borderSubtle bg-surface p-6 text-center">
          <p className="text-sm text-textSecondary">No routine yet.</p>
          <button
            type="button"
            disabled={saving}
            onClick={handleLoadPredefined}
            className="mt-4 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-bg"
          >
            <Sparkles className="h-4 w-4" /> Load My 6-Day Split
          </button>
        </div>
      ) : (
        <>
          {/* Compact Routine Picker + Overflow Menu */}
          <div className="relative mt-4 flex items-center gap-2">
            <select
              value={activeRoutine?.id || ''}
              onChange={(e) => {
                setSelectedRoutineId(e.target.value);
                setExpandedIdx(null);
              }}
              aria-label="Select routine"
              className="min-h-[44px] flex-1 rounded-xl border border-borderSubtle bg-surface px-3 text-sm font-semibold text-textPrimary outline-none focus:border-accent"
            >
              {routines.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.is_active ? ' (Active)' : ''}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Routine options"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-borderSubtle bg-surface text-textSecondary"
            >
              <MoreHorizontal className="h-5 w-5" />
            </button>

            {menuOpen && activeRoutine && (
              <div className="absolute right-0 top-12 z-20 w-48 overflow-hidden rounded-xl border border-borderSubtle bg-elevated py-1 shadow-xl">
                {!activeRoutine.is_active && (
                  <button
                    type="button"
                    onClick={handleActivate}
                    className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-accent hover:bg-surface"
                  >
                    <Check className="h-4 w-4" /> Set Active
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleLoadPredefined}
                  className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-textPrimary hover:bg-surface"
                >
                  <Sparkles className="h-4 w-4 text-accent" /> Load 6-Day Split
                </button>
                <button
                  type="button"
                  onClick={handleDuplicate}
                  className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-textPrimary hover:bg-surface"
                >
                  <Copy className="h-4 w-4 text-textSecondary" /> Duplicate
                </button>
                <button
                  type="button"
                  onClick={handleDeleteRoutine}
                  className="flex min-h-[42px] w-full items-center gap-2.5 px-3.5 text-left text-sm text-danger hover:bg-surface"
                >
                  <Trash2 className="h-4 w-4" /> Delete Routine
                </button>
              </div>
            )}
          </div>

          {/* Clean Weekday Tabs */}
          <div className="mt-4 grid grid-cols-7 gap-1">
            {WEEKDAY_SHORT.map((label, weekday) => {
              const isSelected = selectedWeekday === weekday;
              const dayObj = activeRoutine?.days.find((d) => d.weekday === weekday);
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setSelectedWeekday(weekday);
                    setExpandedIdx(null);
                  }}
                  className={`flex min-h-[42px] flex-col items-center justify-center rounded-xl text-xs font-semibold transition ${
                    isSelected
                      ? 'bg-accent text-bg'
                      : dayObj?.is_rest_day
                      ? 'bg-surface/50 text-textSecondary/60'
                      : 'bg-surface text-textSecondary'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Day Panel */}
          {currentDay && (
            <div className="mt-4">
              <div className="flex items-center justify-between gap-3 px-0.5">
                <input
                  value={currentDay.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    if (!activeRoutine) return;
                    const updated = {
                      ...activeRoutine,
                      days: activeRoutine.days.map((d) =>
                        d.weekday === currentDay.weekday ? { ...d, name } : d
                      ),
                    };
                    setRoutines(routines.map((r) => (r.id === updated.id ? updated : r)));
                  }}
                  onBlur={() => saveDay(currentDay)}
                  aria-label="Workout day name"
                  className="min-h-[38px] flex-1 bg-transparent text-lg font-bold text-textPrimary outline-none focus:text-accent"
                />
                <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-textSecondary">
                  <input
                    type="checkbox"
                    checked={currentDay.is_rest_day}
                    onChange={(e) => saveDay({ ...currentDay, is_rest_day: e.target.checked })}
                    className="h-4 w-4 accent-accent"
                  />
                  Rest
                </label>
              </div>

              {currentDay.linked_day_id && !currentDay.is_rest_day && (
                <label className="mt-1 flex cursor-pointer items-center gap-2 px-0.5 text-xs text-textSecondary">
                  <input
                    type="checkbox"
                    checked={applyToLinked}
                    onChange={(e) => setApplyToLinked(e.target.checked)}
                    className="accent-accent"
                  />
                  Sync edits with paired day
                </label>
              )}

              {currentDay.is_rest_day ? (
                <div className="mt-4 rounded-card border border-borderSubtle bg-surface py-10 text-center">
                  <p className="text-sm font-medium text-textPrimary">Rest Day</p>
                  <p className="mt-1 text-xs text-textSecondary">Uncheck Rest to add exercises.</p>
                </div>
              ) : (
                <div className="mt-3 overflow-hidden rounded-card border border-borderSubtle bg-surface">
                  {currentDay.exercises.length === 0 ? (
                    <p className="px-4 py-8 text-center text-xs text-textSecondary">
                      No exercises yet. Tap Add Exercise below.
                    </p>
                  ) : (
                    <div className="divide-y divide-borderSubtle">
                      {currentDay.exercises.map((ex, idx) => {
                        const isOpen = expandedIdx === idx;
                        return (
                          <div key={ex.id || idx}>
                            <button
                              type="button"
                              onClick={() => setExpandedIdx(isOpen ? null : idx)}
                              className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-elevated/50"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium text-textPrimary">
                                  {ex.exercise_name || 'Exercise'}
                                </p>
                                <p className="mt-0.5 text-xs tabular-nums text-textSecondary">
                                  {ex.target_sets} × {ex.target_min_reps ?? 8}–{ex.target_max_reps ?? 12} · {ex.rest_seconds}s
                                  {ex.is_warmup ? ' · Warm-up' : ''}
                                </p>
                              </div>
                              {isOpen ? (
                                <ChevronUp className="h-4 w-4 shrink-0 text-textSecondary" />
                              ) : (
                                <ChevronDown className="h-4 w-4 shrink-0 text-textSecondary" />
                              )}
                            </button>

                            {isOpen && (
                              <div className="space-y-3 border-t border-borderSubtle bg-elevated/40 px-4 py-3">
                                <div className="grid grid-cols-4 gap-2 text-xs">
                                  <div>
                                    <label className="text-[10px] text-textSecondary">Sets</label>
                                    <input
                                      type="number"
                                      inputMode="numeric"
                                      defaultValue={ex.target_sets}
                                      onBlur={(e) =>
                                        updateExerciseField(idx, {
                                          target_sets: Math.max(1, Number(e.target.value) || 3),
                                        })
                                      }
                                      className="mt-0.5 min-h-[38px] w-full rounded-lg border border-borderSubtle bg-surface px-2 text-center tabular-nums text-textPrimary"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-textSecondary">Min</label>
                                    <input
                                      type="number"
                                      inputMode="numeric"
                                      defaultValue={ex.target_min_reps ?? 8}
                                      onBlur={(e) =>
                                        updateExerciseField(idx, {
                                          target_min_reps: Number(e.target.value) || 8,
                                        })
                                      }
                                      className="mt-0.5 min-h-[38px] w-full rounded-lg border border-borderSubtle bg-surface px-2 text-center tabular-nums text-textPrimary"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-textSecondary">Max</label>
                                    <input
                                      type="number"
                                      inputMode="numeric"
                                      defaultValue={ex.target_max_reps ?? 12}
                                      onBlur={(e) =>
                                        updateExerciseField(idx, {
                                          target_max_reps: Number(e.target.value) || 12,
                                        })
                                      }
                                      className="mt-0.5 min-h-[38px] w-full rounded-lg border border-borderSubtle bg-surface px-2 text-center tabular-nums text-textPrimary"
                                    />
                                  </div>
                                  <div>
                                    <label className="text-[10px] text-textSecondary">Rest (s)</label>
                                    <input
                                      type="number"
                                      inputMode="numeric"
                                      defaultValue={ex.rest_seconds}
                                      onBlur={(e) =>
                                        updateExerciseField(idx, {
                                          rest_seconds: Number(e.target.value) || 90,
                                        })
                                      }
                                      className="mt-0.5 min-h-[38px] w-full rounded-lg border border-borderSubtle bg-surface px-2 text-center tabular-nums text-textPrimary"
                                    />
                                  </div>
                                </div>

                                <div className="flex items-center justify-between pt-0.5">
                                  <div className="flex gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => moveExercise(idx, -1)}
                                      disabled={idx === 0}
                                      aria-label="Move up"
                                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-borderSubtle bg-surface text-textSecondary disabled:opacity-40"
                                    >
                                      <ArrowUp className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => moveExercise(idx, 1)}
                                      disabled={idx === currentDay.exercises.length - 1}
                                      aria-label="Move down"
                                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-borderSubtle bg-surface text-textSecondary disabled:opacity-40"
                                    >
                                      <ArrowDown className="h-4 w-4" />
                                    </button>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => removeExercise(idx)}
                                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-danger/30 bg-danger/10 px-3 text-xs font-medium text-danger"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" /> Remove
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="flex min-h-[48px] w-full items-center justify-center gap-1.5 border-t border-borderSubtle text-sm font-semibold text-accent transition hover:bg-accent/5"
                  >
                    <Plus className="h-4 w-4" /> Add Exercise
                  </button>
                </div>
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
