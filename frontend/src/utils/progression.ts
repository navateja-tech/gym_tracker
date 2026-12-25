import { WorkoutExercise, WorkoutSession, WorkoutSet } from '../types';

export interface OverloadSuggestion {
  status: 'ready_to_increase' | 'progressing' | 'hold' | 'none';
  message: string;
  suggestedWeightKg?: number;
}

export function getEligibleWorkingSets(sets: WorkoutSet[]): WorkoutSet[] {
  return sets.filter((s) => s.is_completed && s.set_type === 'working');
}

export function estimate1RM(weightKg: number, reps: number): number | null {
  if (weightKg <= 0 || reps <= 0 || reps > 15) return null;
  if (reps === 1) return Math.round(weightKg * 10) / 10;
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

export function calculateSetVolumeKg(
  set: WorkoutSet,
  convention: string
): number {
  if (!set.is_completed || set.set_type === 'warmup') return 0;
  if (set.weight_kg === null || set.reps === null) return 0;
  const multiplier = convention === 'per_hand' ? 2 : 1;
  return set.weight_kg * multiplier * set.reps;
}

export function calculateSessionVolumeKg(session: WorkoutSession): number {
  let total = 0;
  for (const ex of session.exercises) {
    if (ex.is_warmup) continue;
    for (const s of ex.sets) {
      total += calculateSetVolumeKg(s, ex.weight_convention_snapshot);
    }
  }
  return Math.round(total * 10) / 10;
}

export function getOverloadSuggestion(
  current: WorkoutExercise,
  previous: WorkoutExercise | null
): OverloadSuggestion {
  if (current.is_warmup) {
    return { status: 'none', message: '' };
  }
  const working = getEligibleWorkingSets(current.sets);
  const maxTarget = current.target_max_reps;
  const minTarget = current.target_min_reps ?? 8;

  if (current.tracking_type_snapshot === 'weight_reps' && maxTarget && working.length >= current.target_sets) {
    const allHaveWeight = working.every((s) => (s.weight_kg ?? 0) > 0 && s.reps !== null);
    if (allHaveWeight) {
      const topWeight = Math.max(...working.map((s) => s.weight_kg ?? 0));
      const allHitMax = working.every((s) => (s.reps ?? 0) >= maxTarget && s.weight_kg === topWeight);
      if (allHitMax) {
        return {
          status: 'ready_to_increase',
          message: `All ${working.length} working sets hit ${maxTarget} reps. Consider +${current.weight_increment_kg} kg next session.`,
          suggestedWeightKg: topWeight + current.weight_increment_kg,
        };
      }
      const remaining = working.reduce((acc, s) => acc + Math.max(0, maxTarget - (s.reps ?? 0)), 0);
      if (remaining > 0) {
        return {
          status: 'progressing',
          message: `${remaining} total rep${remaining === 1 ? '' : 's'} away from upper target (${current.target_sets} × ${maxTarget}).`,
        };
      }
    }
  }

  if (previous) {
    const prevWorking = getEligibleWorkingSets(previous.sets);
    if (prevWorking.length > 0 && current.tracking_type_snapshot === 'assisted_reps') {
      const prevMin = Math.min(...prevWorking.map((s) => s.weight_kg ?? 999));
      const currMin = working.length ? Math.min(...working.map((s) => s.weight_kg ?? 999)) : 999;
      if (currMin < prevMin) {
        return { status: 'progressing', message: 'Lower assistance achieved compared to last session.' };
      }
    }
    if (prevWorking.length > 0 && working.length === 0) {
      const top = prevWorking[0];
      return {
        status: 'hold',
        message: `Previous: ${top.weight_kg ?? 'BW'} × ${top.reps ?? 0} (Target ${minTarget}–${maxTarget ?? minTarget})`,
      };
    }
  }

  return { status: 'none', message: '' };
}
