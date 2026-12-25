# Personal Gym Tracker — PostgreSQL Database Schema

All primary keys are `UUID` (v4 or deterministic UUIDv5 for seeded system records). All timestamps are stored as `TIMESTAMPTZ` in UTC. Mutable user-owned records include `version` (`INTEGER NOT NULL DEFAULT 1`), `created_at`, `updated_at`, and `deleted_at` (nullable soft-delete tombstone) for reliable offline sync and conflict detection.

## Tables

### Authentication & User Configuration
1. **`users`**
   - `id` UUID PK
   - `email` VARCHAR(255) UNIQUE NOT NULL
   - `password_hash` TEXT NOT NULL
   - `full_name` VARCHAR(120) NOT NULL DEFAULT ''
   - `timezone` VARCHAR(64) NOT NULL DEFAULT 'UTC'
   - `is_active` BOOLEAN NOT NULL DEFAULT TRUE
   - `created_at`, `updated_at` TIMESTAMPTZ
2. **`user_preferences`**
   - `user_id` UUID PK FK → `users.id` ON DELETE CASCADE
   - `unit_system` VARCHAR(8) NOT NULL DEFAULT 'kg' (`kg` | `lb`)
   - `default_rest_seconds` INTEGER NOT NULL DEFAULT 90
   - `default_target_sets` INTEGER NOT NULL DEFAULT 3
   - `default_min_reps` INTEGER NOT NULL DEFAULT 8
   - `default_max_reps` INTEGER NOT NULL DEFAULT 12
   - `default_weight_increment_kg` NUMERIC(6,2) NOT NULL DEFAULT 2.5
   - `auto_start_timer` BOOLEAN NOT NULL DEFAULT TRUE
   - `auto_expand_timer` BOOLEAN NOT NULL DEFAULT FALSE
   - `timer_sound` BOOLEAN NOT NULL DEFAULT TRUE
   - `timer_vibration` BOOLEAN NOT NULL DEFAULT TRUE
   - `show_previous_values` BOOLEAN NOT NULL DEFAULT TRUE
   - `auto_prefill_previous` BOOLEAN NOT NULL DEFAULT TRUE
   - `theme` VARCHAR(16) NOT NULL DEFAULT 'dark' (`dark` | `light` | `system`)
   - `predefined_routine_loaded` BOOLEAN NOT NULL DEFAULT FALSE
   - `onboarding_completed` BOOLEAN NOT NULL DEFAULT FALSE
   - `version`, `updated_at`
3. **`auth_sessions`**
   - `id` UUID PK
   - `user_id` UUID FK → `users.id` ON DELETE CASCADE
   - `token_hash` VARCHAR(128) UNIQUE NOT NULL
   - `user_agent` TEXT
   - `ip_address` VARCHAR(64)
   - `remember_me` BOOLEAN NOT NULL DEFAULT TRUE
   - `expires_at` TIMESTAMPTZ NOT NULL
   - `last_seen_at` TIMESTAMPTZ NOT NULL
   - `revoked_at` TIMESTAMPTZ
   - `created_at` TIMESTAMPTZ
4. **`password_reset_tokens`**
   - `id` UUID PK
   - `user_id` UUID FK → `users.id` ON DELETE CASCADE
   - `token_hash` VARCHAR(128) UNIQUE NOT NULL
   - `expires_at` TIMESTAMPTZ NOT NULL
   - `used_at` TIMESTAMPTZ
   - `created_at` TIMESTAMPTZ

### Exercise Library
5. **`muscle_groups`**
   - `id` VARCHAR(64) PK (e.g. `upper_chest`, `lats`, `side_delts`)
   - `name` VARCHAR(80) NOT NULL
   - `category` VARCHAR(40) NOT NULL (e.g. `Chest`, `Back`, `Shoulders`, `Legs`, `Core`)
6. **`equipment`**
   - `id` VARCHAR(64) PK (e.g. `barbell`, `dumbbell`, `cable`)
   - `name` VARCHAR(80) NOT NULL
7. **`exercises`**
   - `id` UUID PK
   - `slug` VARCHAR(120) UNIQUE (for idempotent system seeding)
   - `owner_user_id` UUID nullable FK → `users.id` ON DELETE CASCADE (NULL = global built-in)
   - `name` VARCHAR(160) NOT NULL
   - `aliases` JSONB NOT NULL DEFAULT '[]'
   - `primary_muscle_id` VARCHAR(64) NOT NULL FK → `muscle_groups.id`
   - `equipment_id` VARCHAR(64) NOT NULL FK → `equipment.id`
   - `tracking_type` VARCHAR(40) NOT NULL (`weight_reps`, `bodyweight_reps`, `weighted_bodyweight`, `assisted_reps`, `duration`, `weight_duration`, `distance_duration`, `weight_distance`, `distance`, `reps_duration`)
   - `weight_convention` VARCHAR(40) NOT NULL DEFAULT 'total' (`total`, `per_hand`, `stack`, `additional`, `assistance`, `none`)
   - `description` TEXT NOT NULL DEFAULT ''
   - `instructions` TEXT NOT NULL DEFAULT ''
   - `is_custom` BOOLEAN NOT NULL DEFAULT FALSE
   - `is_archived` BOOLEAN NOT NULL DEFAULT FALSE
   - `version`, `created_at`, `updated_at`, `deleted_at`
8. **`exercise_muscles`**
   - `exercise_id` UUID FK → `exercises.id` ON DELETE CASCADE
   - `muscle_group_id` VARCHAR(64) FK → `muscle_groups.id`
   - `role` VARCHAR(16) NOT NULL DEFAULT 'secondary'
   - PK (`exercise_id`, `muscle_group_id`)
9. **`exercise_alternatives`**
   - `exercise_id` UUID FK → `exercises.id` ON DELETE CASCADE
   - `alternative_exercise_id` UUID FK → `exercises.id` ON DELETE CASCADE
   - PK (`exercise_id`, `alternative_exercise_id`)
10. **`favorite_exercises`**
    - `user_id` UUID FK → `users.id` ON DELETE CASCADE
    - `exercise_id` UUID FK → `exercises.id` ON DELETE CASCADE
    - `created_at` TIMESTAMPTZ
    - PK (`user_id`, `exercise_id`)

### Routines
11. **`routines`**
    - `id` UUID PK
    - `user_id` UUID NOT NULL FK → `users.id` ON DELETE CASCADE
    - `name` VARCHAR(160) NOT NULL
    - `description` TEXT NOT NULL DEFAULT ''
    - `is_active` BOOLEAN NOT NULL DEFAULT FALSE
    - `is_archived` BOOLEAN NOT NULL DEFAULT FALSE
    - `is_template` BOOLEAN NOT NULL DEFAULT FALSE
    - `source_template_key` VARCHAR(80) nullable (prevents duplicate import of predefined routine)
    - `version`, `created_at`, `updated_at`, `deleted_at`
12. **`routine_days`**
    - `id` UUID PK
    - `routine_id` UUID NOT NULL FK → `routines.id` ON DELETE CASCADE
    - `weekday` SMALLINT NOT NULL (0=Mon .. 6=Sun)
    - `name` VARCHAR(160) NOT NULL
    - `is_rest_day` BOOLEAN NOT NULL DEFAULT FALSE
    - `linked_day_id` UUID nullable (optional paired day for "apply to both" e.g. Mon↔Fri)
    - `notes` TEXT NOT NULL DEFAULT ''
    - `version`, `created_at`, `updated_at`, `deleted_at`
    - UNIQUE (`routine_id`, `weekday`)
13. **`routine_exercises`**
    - `id` UUID PK
    - `routine_day_id` UUID NOT NULL FK → `routine_days.id` ON DELETE CASCADE
    - `exercise_id` UUID NOT NULL FK → `exercises.id`
    - `order_index` INTEGER NOT NULL
    - `section_label` VARCHAR(60) NOT NULL DEFAULT 'Main' (`Warm-up`, `Chest`, `Legs`, etc.)
    - `is_warmup` BOOLEAN NOT NULL DEFAULT FALSE
    - `target_sets` SMALLINT NOT NULL DEFAULT 3
    - `target_min_reps` SMALLINT nullable
    - `target_max_reps` SMALLINT nullable
    - `target_duration_seconds` INTEGER nullable
    - `target_weight_kg` NUMERIC(8,2) nullable
    - `rest_seconds` INTEGER NOT NULL DEFAULT 90
    - `weight_increment_kg` NUMERIC(6,2) NOT NULL DEFAULT 2.5
    - `superset_group` VARCHAR(32) nullable
    - `notes` TEXT NOT NULL DEFAULT ''
    - `alternative_exercise_ids` JSONB NOT NULL DEFAULT '[]'
    - `version`, `created_at`, `updated_at`, `deleted_at`

### Workouts & History (Snapshot Isolated)
14. **`workout_sessions`**
    - `id` UUID PK
    - `user_id` UUID NOT NULL FK → `users.id` ON DELETE CASCADE
    - `routine_id` UUID nullable (informational link only, no hard cascade)
    - `routine_day_id` UUID nullable
    - `name` VARCHAR(160) NOT NULL
    - `status` VARCHAR(20) NOT NULL DEFAULT 'in_progress' (`in_progress` | `paused` | `completed` | `discarded`)
    - `workout_date` DATE NOT NULL
    - `started_at` TIMESTAMPTZ NOT NULL
    - `paused_at` TIMESTAMPTZ nullable
    - `total_paused_seconds` INTEGER NOT NULL DEFAULT 0
    - `ended_at` TIMESTAMPTZ nullable
    - `duration_seconds` INTEGER nullable
    - `notes` TEXT NOT NULL DEFAULT ''
    - `idempotency_key` VARCHAR(128) nullable UNIQUE
    - `version`, `created_at`, `updated_at`, `deleted_at`
15. **`workout_exercises`**
    - `id` UUID PK
    - `session_id` UUID NOT NULL FK → `workout_sessions.id` ON DELETE CASCADE
    - `exercise_id` UUID NOT NULL (original reference for analytics/history)
    - `exercise_name_snapshot` VARCHAR(160) NOT NULL
    - `primary_muscle_snapshot` VARCHAR(64) NOT NULL
    - `equipment_snapshot` VARCHAR(64) NOT NULL
    - `tracking_type_snapshot` VARCHAR(40) NOT NULL
    - `weight_convention_snapshot` VARCHAR(40) NOT NULL DEFAULT 'total'
    - `section_label` VARCHAR(60) NOT NULL DEFAULT 'Main'
    - `order_index` INTEGER NOT NULL
    - `is_warmup` BOOLEAN NOT NULL DEFAULT FALSE
    - `is_skipped` BOOLEAN NOT NULL DEFAULT FALSE
    - `is_completed` BOOLEAN NOT NULL DEFAULT FALSE
    - `target_sets` SMALLINT NOT NULL DEFAULT 3
    - `target_min_reps` SMALLINT nullable
    - `target_max_reps` SMALLINT nullable
    - `rest_seconds` INTEGER NOT NULL DEFAULT 90
    - `weight_increment_kg` NUMERIC(6,2) NOT NULL DEFAULT 2.5
    - `superset_group` VARCHAR(32) nullable
    - `notes` TEXT NOT NULL DEFAULT ''
    - `version`, `created_at`, `updated_at`, `deleted_at`
16. **`workout_sets`**
    - `id` UUID PK
    - `workout_exercise_id` UUID NOT NULL FK → `workout_exercises.id` ON DELETE CASCADE
    - `set_number` SMALLINT NOT NULL
    - `set_type` VARCHAR(20) NOT NULL DEFAULT 'working' (`working` | `warmup` | `drop` | `failure`)
    - `weight_kg` NUMERIC(8,2) nullable
    - `reps` INTEGER nullable
    - `duration_seconds` INTEGER nullable
    - `distance_meters` NUMERIC(10,2) nullable
    - `band_level` VARCHAR(40) nullable
    - `side` VARCHAR(16) nullable (`both` | `left` | `right`)
    - `rpe` NUMERIC(3,1) nullable
    - `rir` SMALLINT nullable
    - `rest_seconds_actual` INTEGER nullable
    - `is_completed` BOOLEAN NOT NULL DEFAULT FALSE
    - `completed_at` TIMESTAMPTZ nullable
    - `is_pr` BOOLEAN NOT NULL DEFAULT FALSE
    - `version`, `created_at`, `updated_at`, `deleted_at`
17. **`workout_notes`**
    - `id` UUID PK
    - `session_id` UUID NOT NULL FK → `workout_sessions.id` ON DELETE CASCADE
    - `content` TEXT NOT NULL
    - `created_at`, `updated_at`
18. **`bodyweight_logs`**
    - `id` UUID PK
    - `user_id` UUID NOT NULL FK → `users.id` ON DELETE CASCADE
    - `log_date` DATE NOT NULL
    - `weight_kg` NUMERIC(6,2) NOT NULL
    - `notes` TEXT NOT NULL DEFAULT ''
    - `version`, `created_at`, `updated_at`, `deleted_at`

### Synchronization
19. **`sync_operations`**
    - `id` UUID PK
    - `user_id` UUID NOT NULL FK → `users.id` ON DELETE CASCADE
    - `idempotency_key` VARCHAR(128) NOT NULL
    - `entity_type` VARCHAR(40) NOT NULL
    - `entity_id` UUID NOT NULL
    - `operation` VARCHAR(16) NOT NULL
    - `status` VARCHAR(24) NOT NULL (`applied` | `conflict` | `rejected`)
    - `response_payload` JSONB
    - `created_at` TIMESTAMPTZ
    - UNIQUE (`user_id`, `idempotency_key`)
20. **`sync_conflicts`**
    - `id` UUID PK
    - `user_id` UUID NOT NULL FK → `users.id` ON DELETE CASCADE
    - `entity_type` VARCHAR(40) NOT NULL
    - `entity_id` UUID NOT NULL
    - `client_version` INTEGER NOT NULL
    - `server_version` INTEGER NOT NULL
    - `client_payload` JSONB NOT NULL
    - `server_payload` JSONB NOT NULL
    - `resolution` VARCHAR(24) nullable (`keep_local` | `keep_server`)
    - `resolved_at` TIMESTAMPTZ nullable
    - `created_at` TIMESTAMPTZ

## Legacy Migration Support

An optional import helper in `backend/app/services/backup_service.py` accepts both the new v2 JSON backup format and legacy `workout_sync_records` arrays, mapping records idempotently by key/ID so existing user data can be migrated safely without duplication.
