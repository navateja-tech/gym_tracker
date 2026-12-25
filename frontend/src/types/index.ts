export type TrackingType =
  | 'weight_reps'
  | 'bodyweight_reps'
  | 'weighted_bodyweight'
  | 'assisted_reps'
  | 'duration'
  | 'weight_duration'
  | 'distance_duration'
  | 'weight_distance'
  | 'distance'
  | 'reps_duration';

export type WeightConvention = 'total' | 'per_hand' | 'stack' | 'additional' | 'assistance' | 'none';
export type SetType = 'working' | 'warmup' | 'drop' | 'failure';
export type UnitSystem = 'kg' | 'lb';
export type ThemeMode = 'dark' | 'light' | 'system';

export interface UserPreferences {
  unit_system: UnitSystem;
  default_rest_seconds: number;
  default_target_sets: number;
  default_min_reps: number;
  default_max_reps: number;
  default_weight_increment_kg: number;
  auto_start_timer: boolean;
  auto_expand_timer: boolean;
  timer_sound: boolean;
  timer_vibration: boolean;
  show_previous_values: boolean;
  auto_prefill_previous: boolean;
  theme: ThemeMode;
  predefined_routine_loaded: boolean;
  onboarding_completed: boolean;
  version?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  timezone: string;
  created_at: string;
  preferences: UserPreferences;
}

export interface Exercise {
  id: string;
  slug?: string | null;
  name: string;
  aliases: string[];
  primary_muscle_id: string;
  secondary_muscle_ids: string[];
  equipment_id: string;
  tracking_type: TrackingType;
  weight_convention: WeightConvention;
  description: string;
  instructions?: string;
  is_custom: boolean;
  is_archived: boolean;
  is_favorite: boolean;
  alternative_exercise_ids: string[];
  version?: number;
}

export interface MuscleGroup {
  id: string;
  name: string;
  category: string;
}

export interface EquipmentItem {
  id: string;
  name: string;
}

export interface RoutineExercise {
  id: string;
  routine_day_id?: string;
  exercise_id: string;
  exercise_name?: string;
  primary_muscle_id?: string;
  equipment_id?: string;
  tracking_type?: TrackingType;
  order_index: number;
  section_label: string;
  is_warmup: boolean;
  target_sets: number;
  target_min_reps: number | null;
  target_max_reps: number | null;
  target_duration_seconds?: number | null;
  target_weight_kg?: number | null;
  rest_seconds: number;
  weight_increment_kg: number;
  superset_group?: string | null;
  notes: string;
  alternative_exercise_ids: string[];
}

export interface RoutineDay {
  id: string;
  routine_id?: string;
  weekday: number; // 0=Mon..6=Sun
  name: string;
  is_rest_day: boolean;
  linked_day_id?: string | null;
  notes: string;
  exercises: RoutineExercise[];
}

export interface Routine {
  id: string;
  name: string;
  description: string;
  is_active: boolean;
  is_archived: boolean;
  is_template: boolean;
  source_template_key?: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  days: RoutineDay[];
}

export interface WorkoutSet {
  id: string;
  workout_exercise_id?: string;
  set_number: number;
  set_type: SetType;
  weight_kg: number | null;
  reps: number | null;
  duration_seconds: number | null;
  distance_meters: number | null;
  band_level?: string | null;
  side?: 'both' | 'left' | 'right' | null;
  rpe?: number | null;
  rir?: number | null;
  rest_seconds_actual?: number | null;
  is_completed: boolean;
  completed_at?: string | null;
  is_pr?: boolean;
  version?: number;
}

export interface WorkoutExercise {
  id: string;
  session_id?: string;
  exercise_id: string;
  exercise_name_snapshot: string;
  primary_muscle_snapshot: string;
  equipment_snapshot: string;
  tracking_type_snapshot: TrackingType;
  weight_convention_snapshot: WeightConvention;
  section_label: string;
  order_index: number;
  is_warmup: boolean;
  is_skipped: boolean;
  is_completed: boolean;
  target_sets: number;
  target_min_reps: number | null;
  target_max_reps: number | null;
  rest_seconds: number;
  weight_increment_kg: number;
  superset_group?: string | null;
  notes: string;
  sets: WorkoutSet[];
}

export interface WorkoutSession {
  id: string;
  routine_id?: string | null;
  routine_day_id?: string | null;
  name: string;
  status: 'in_progress' | 'paused' | 'completed' | 'discarded';
  workout_date: string; // YYYY-MM-DD
  started_at: string;
  paused_at?: string | null;
  total_paused_seconds: number;
  ended_at?: string | null;
  duration_seconds?: number | null;
  notes: string;
  version: number;
  created_at: string;
  updated_at: string;
  exercises: WorkoutExercise[];
}

export interface BodyweightLog {
  id: string;
  log_date: string;
  weight_kg: number;
  notes: string;
  version?: number;
}

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'pending' | 'failed' | 'conflict';

export interface SyncOutboxItem {
  id?: number;
  user_id: string;
  idempotency_key: string;
  entity_type: 'workout_session' | 'bodyweight_log';
  entity_id: string;
  operation: 'upsert' | 'delete';
  base_version: number;
  payload: Record<string, unknown>;
  attempts: number;
  next_retry_at: number;
  created_at: string;
  last_error?: string;
}

export interface SyncConflict {
  id: string;
  entity_type: string;
  entity_id: string;
  client_version: number;
  server_version: number;
  client_payload: Record<string, unknown>;
  server_payload: Record<string, unknown>;
  created_at: string;
}
