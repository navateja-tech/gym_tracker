import { useMemo, useState } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import { Exercise, TrackingType } from '../types';
import { apiRequest } from '../services/api';
import { useAppStore } from '../stores/appStore';

interface ExercisePickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (exercise: Exercise) => void;
  title?: string;
}

const MUSCLE_FILTERS = [
  { id: '', label: 'All' },
  { id: 'upper_chest', label: 'Upper Chest' },
  { id: 'middle_chest', label: 'Chest' },
  { id: 'lats', label: 'Lats' },
  { id: 'upper_back', label: 'Upper Back' },
  { id: 'side_delts', label: 'Side Delts' },
  { id: 'rear_delts', label: 'Rear Delts' },
  { id: 'biceps', label: 'Biceps' },
  { id: 'triceps_long', label: 'Triceps' },
  { id: 'quadriceps', label: 'Quads' },
  { id: 'hamstrings', label: 'Hamstrings' },
  { id: 'glutes', label: 'Glutes' },
  { id: 'abs', label: 'Abs' },
];

export function ExercisePickerModal({ open, onClose, onSelect, title = 'Add Exercise' }: ExercisePickerModalProps) {
  const { exercises, setExercises } = useAppStore();
  const [search, setSearch] = useState('');
  const [muscleFilter, setMuscleFilter] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [creating, setCreating] = useState(false);

  const [newName, setNewName] = useState('');
  const [newMuscle, setNewMuscle] = useState('middle_chest');
  const [newEquip, setNewEquip] = useState('dumbbell');
  const [newTracking, setNewTracking] = useState<TrackingType>('weight_reps');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return exercises.filter((ex) => {
      if (ex.is_archived) return false;
      if (favoritesOnly && !ex.is_favorite) return false;
      if (muscleFilter && ex.primary_muscle_id !== muscleFilter) return false;
      if (!q) return true;
      const hay = [ex.name, ex.primary_muscle_id, ex.equipment_id, ...(ex.aliases || [])].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [exercises, search, muscleFilter, favoritesOnly]);

  if (!open) return null;

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const created = await apiRequest<Exercise>('/api/v1/exercises', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          primary_muscle_id: newMuscle,
          equipment_id: newEquip,
          tracking_type: newTracking,
          weight_convention: newEquip === 'dumbbell' ? 'per_hand' : 'total',
        }),
      });
      setExercises([created, ...exercises]);
      onSelect(created);
      setCreating(false);
      setNewName('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg safe-top-only safe-bottom">
      <div className="flex items-center justify-between border-b border-borderSubtle px-4 py-3">
        <h2 className="text-lg font-semibold text-textPrimary">{title}</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="flex min-h-[40px] items-center gap-1 rounded-full border border-borderSubtle bg-surface px-3 text-xs font-medium text-accent"
          >
            <Plus className="h-4 w-4" /> Custom
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-borderSubtle bg-surface text-textPrimary"
            aria-label="Close picker"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {creating ? (
        <form onSubmit={handleCreateCustom} className="space-y-4 p-4">
          <div>
            <label className="mb-1 block text-xs text-textSecondary">Exercise Name</label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Cable Chest Press"
              className="min-h-[46px] w-full rounded-card border border-borderSubtle bg-surface px-3 text-textPrimary outline-none focus:border-accent"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-textSecondary">Primary Muscle</label>
              <select
                value={newMuscle}
                onChange={(e) => setNewMuscle(e.target.value)}
                className="min-h-[46px] w-full rounded-card border border-borderSubtle bg-surface px-3 text-textPrimary"
              >
                {MUSCLE_FILTERS.filter((m) => m.id).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-textSecondary">Equipment</label>
              <select
                value={newEquip}
                onChange={(e) => setNewEquip(e.target.value)}
                className="min-h-[46px] w-full rounded-card border border-borderSubtle bg-surface px-3 text-textPrimary"
              >
                <option value="dumbbell">Dumbbell</option>
                <option value="barbell">Barbell</option>
                <option value="cable">Cable</option>
                <option value="machine">Machine</option>
                <option value="smith_machine">Smith Machine</option>
                <option value="ez_bar">EZ Bar</option>
                <option value="bodyweight">Bodyweight</option>
                <option value="resistance_band">Resistance Bands</option>
                <option value="kettlebell">Kettlebell</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs text-textSecondary">Tracking Type</label>
            <select
              value={newTracking}
              onChange={(e) => setNewTracking(e.target.value as TrackingType)}
              className="min-h-[46px] w-full rounded-card border border-borderSubtle bg-surface px-3 text-textPrimary"
            >
              <option value="weight_reps">Weight + Repetitions</option>
              <option value="bodyweight_reps">Bodyweight + Repetitions</option>
              <option value="weighted_bodyweight">Bodyweight + Added Weight</option>
              <option value="assisted_reps">Assisted Weight + Reps</option>
              <option value="duration">Duration Only</option>
              <option value="weight_duration">Weight + Duration</option>
              <option value="distance_duration">Distance + Duration</option>
              <option value="weight_distance">Weight + Distance</option>
              <option value="distance">Distance Only</option>
              <option value="reps_duration">Reps + Duration</option>
            </select>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="min-h-[46px] flex-1 rounded-card border border-borderSubtle bg-surface text-sm font-medium text-textPrimary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-card bg-accent text-sm font-semibold text-bg"
            >
              <Check className="h-4 w-4" /> Save & Add
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="space-y-3 border-b border-borderSubtle p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-textSecondary" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search 400+ exercises or aliases…"
                className="min-h-[44px] w-full rounded-card border border-borderSubtle bg-surface pl-10 pr-3 text-textPrimary outline-none focus:border-accent"
              />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setFavoritesOnly((v) => !v)}
                className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-medium ${
                  favoritesOnly
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-borderSubtle bg-surface text-textSecondary'
                }`}
              >
                <Star className="h-3.5 w-3.5" /> Favorites
              </button>
              {MUSCLE_FILTERS.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => setMuscleFilter(m.id)}
                  className={`min-h-[34px] shrink-0 rounded-full border px-3 text-xs font-medium ${
                    muscleFilter === m.id
                      ? 'border-accent bg-accent/15 text-accent'
                      : 'border-borderSubtle bg-surface text-textSecondary'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-2">
            {filtered.length === 0 ? (
              <p className="py-12 text-center text-sm text-textSecondary">No matching exercises found.</p>
            ) : (
              <div className="divide-y divide-borderSubtle">
                {filtered.slice(0, 120).map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => {
                      onSelect(ex);
                      onClose();
                    }}
                    className="flex min-h-[58px] w-full items-center justify-between py-3 text-left"
                  >
                    <div>
                      <p className="text-sm font-medium text-textPrimary">{ex.name}</p>
                      <p className="text-xs capitalize text-textSecondary">
                        {ex.primary_muscle_id.replace(/_/g, ' ')} • {ex.equipment_id.replace(/_/g, ' ')}
                      </p>
                    </div>
                    <Plus className="h-5 w-5 text-accent" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
