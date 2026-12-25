"""Initial PostgreSQL schema for Personal Gym Tracker.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-25
"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa

from app.models.base import GUID, JSONBCompat

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False, unique=True),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column("full_name", sa.String(120), nullable=False, server_default=""),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="UTC"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "user_preferences",
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("unit_system", sa.String(8), nullable=False, server_default="kg"),
        sa.Column("default_rest_seconds", sa.Integer(), nullable=False, server_default="90"),
        sa.Column("default_target_sets", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("default_min_reps", sa.Integer(), nullable=False, server_default="8"),
        sa.Column("default_max_reps", sa.Integer(), nullable=False, server_default="12"),
        sa.Column("default_weight_increment_kg", sa.Numeric(6, 2), nullable=False, server_default="2.5"),
        sa.Column("auto_start_timer", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("auto_expand_timer", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("timer_sound", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("timer_vibration", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("show_previous_values", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("auto_prefill_previous", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("theme", sa.String(16), nullable=False, server_default="dark"),
        sa.Column("predefined_routine_loaded", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("onboarding_completed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "auth_sessions",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("user_agent", sa.Text(), nullable=True),
        sa.Column("ip_address", sa.String(64), nullable=True),
        sa.Column("remember_me", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_auth_sessions_user_id", "auth_sessions", ["user_id"])
    op.create_index("ix_auth_sessions_token_hash", "auth_sessions", ["token_hash"], unique=True)

    op.create_table(
        "password_reset_tokens",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "muscle_groups",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("category", sa.String(40), nullable=False),
    )
    op.create_index("ix_muscle_groups_category", "muscle_groups", ["category"])

    op.create_table(
        "equipment",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(80), nullable=False),
    )

    op.create_table(
        "exercises",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("slug", sa.String(120), nullable=True, unique=True),
        sa.Column("owner_user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("aliases", JSONBCompat, nullable=False, server_default="[]"),
        sa.Column("primary_muscle_id", sa.String(64), sa.ForeignKey("muscle_groups.id"), nullable=False),
        sa.Column("equipment_id", sa.String(64), sa.ForeignKey("equipment.id"), nullable=False),
        sa.Column("tracking_type", sa.String(40), nullable=False, server_default="weight_reps"),
        sa.Column("weight_convention", sa.String(40), nullable=False, server_default="total"),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("instructions", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_custom", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_archived", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_exercises_name", "exercises", ["name"])
    op.create_index("ix_exercises_primary_muscle_id", "exercises", ["primary_muscle_id"])
    op.create_index("ix_exercises_equipment_id", "exercises", ["equipment_id"])

    op.create_table(
        "exercise_muscles",
        sa.Column("exercise_id", GUID(), sa.ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("muscle_group_id", sa.String(64), sa.ForeignKey("muscle_groups.id"), primary_key=True),
        sa.Column("role", sa.String(16), nullable=False, server_default="secondary"),
    )

    op.create_table(
        "exercise_alternatives",
        sa.Column("exercise_id", GUID(), sa.ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True),
        sa.Column(
            "alternative_exercise_id",
            GUID(),
            sa.ForeignKey("exercises.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )

    op.create_table(
        "favorite_exercises",
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("exercise_id", GUID(), sa.ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "routines",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_archived", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_template", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("source_template_key", sa.String(80), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_routines_user_id", "routines", ["user_id"])

    op.create_table(
        "routine_days",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("routine_id", GUID(), sa.ForeignKey("routines.id", ondelete="CASCADE"), nullable=False),
        sa.Column("weekday", sa.SmallInteger(), nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("is_rest_day", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("linked_day_id", GUID(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("routine_id", "weekday", name="uq_routine_day_weekday"),
    )

    op.create_table(
        "routine_exercises",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("routine_day_id", GUID(), sa.ForeignKey("routine_days.id", ondelete="CASCADE"), nullable=False),
        sa.Column("exercise_id", GUID(), sa.ForeignKey("exercises.id"), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("section_label", sa.String(60), nullable=False, server_default="Main"),
        sa.Column("is_warmup", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("target_sets", sa.SmallInteger(), nullable=False, server_default="3"),
        sa.Column("target_min_reps", sa.SmallInteger(), nullable=True),
        sa.Column("target_max_reps", sa.SmallInteger(), nullable=True),
        sa.Column("target_duration_seconds", sa.Integer(), nullable=True),
        sa.Column("target_weight_kg", sa.Numeric(8, 2), nullable=True),
        sa.Column("rest_seconds", sa.Integer(), nullable=False, server_default="90"),
        sa.Column("weight_increment_kg", sa.Numeric(6, 2), nullable=False, server_default="2.5"),
        sa.Column("superset_group", sa.String(32), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("alternative_exercise_ids", JSONBCompat, nullable=False, server_default="[]"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "workout_sessions",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("routine_id", GUID(), nullable=True),
        sa.Column("routine_day_id", GUID(), nullable=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="in_progress"),
        sa.Column("workout_date", sa.Date(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("paused_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("total_paused_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("idempotency_key", sa.String(128), nullable=True, unique=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_workout_sessions_user_id", "workout_sessions", ["user_id"])
    op.create_index("ix_workout_sessions_status", "workout_sessions", ["status"])
    op.create_index("ix_workout_sessions_workout_date", "workout_sessions", ["workout_date"])

    op.create_table(
        "workout_exercises",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("session_id", GUID(), sa.ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("exercise_id", GUID(), nullable=False),
        sa.Column("exercise_name_snapshot", sa.String(160), nullable=False),
        sa.Column("primary_muscle_snapshot", sa.String(64), nullable=False, server_default=""),
        sa.Column("equipment_snapshot", sa.String(64), nullable=False, server_default=""),
        sa.Column("tracking_type_snapshot", sa.String(40), nullable=False, server_default="weight_reps"),
        sa.Column("weight_convention_snapshot", sa.String(40), nullable=False, server_default="total"),
        sa.Column("section_label", sa.String(60), nullable=False, server_default="Main"),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("is_warmup", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_skipped", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("is_completed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("target_sets", sa.SmallInteger(), nullable=False, server_default="3"),
        sa.Column("target_min_reps", sa.SmallInteger(), nullable=True),
        sa.Column("target_max_reps", sa.SmallInteger(), nullable=True),
        sa.Column("rest_seconds", sa.Integer(), nullable=False, server_default="90"),
        sa.Column("weight_increment_kg", sa.Numeric(6, 2), nullable=False, server_default="2.5"),
        sa.Column("superset_group", sa.String(32), nullable=True),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "workout_sets",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("workout_exercise_id", GUID(), sa.ForeignKey("workout_exercises.id", ondelete="CASCADE"), nullable=False),
        sa.Column("set_number", sa.SmallInteger(), nullable=False, server_default="1"),
        sa.Column("set_type", sa.String(20), nullable=False, server_default="working"),
        sa.Column("weight_kg", sa.Numeric(8, 2), nullable=True),
        sa.Column("reps", sa.Integer(), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=True),
        sa.Column("distance_meters", sa.Numeric(10, 2), nullable=True),
        sa.Column("band_level", sa.String(40), nullable=True),
        sa.Column("side", sa.String(16), nullable=True),
        sa.Column("rpe", sa.Numeric(3, 1), nullable=True),
        sa.Column("rir", sa.SmallInteger(), nullable=True),
        sa.Column("rest_seconds_actual", sa.Integer(), nullable=True),
        sa.Column("is_completed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("is_pr", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "workout_notes",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("session_id", GUID(), sa.ForeignKey("workout_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )

    op.create_table(
        "bodyweight_logs",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("log_date", sa.Date(), nullable=False),
        sa.Column("weight_kg", sa.Numeric(6, 2), nullable=False),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "sync_operations",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("idempotency_key", sa.String(128), nullable=False),
        sa.Column("entity_type", sa.String(40), nullable=False),
        sa.Column("entity_id", GUID(), nullable=False),
        sa.Column("operation", sa.String(16), nullable=False),
        sa.Column("status", sa.String(24), nullable=False, server_default="applied"),
        sa.Column("response_payload", JSONBCompat, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "idempotency_key", name="uq_sync_op_user_key"),
    )

    op.create_table(
        "sync_conflicts",
        sa.Column("id", GUID(), primary_key=True),
        sa.Column("user_id", GUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("entity_type", sa.String(40), nullable=False),
        sa.Column("entity_id", GUID(), nullable=False),
        sa.Column("client_version", sa.Integer(), nullable=False),
        sa.Column("server_version", sa.Integer(), nullable=False),
        sa.Column("client_payload", JSONBCompat, nullable=False, server_default="{}"),
        sa.Column("server_payload", JSONBCompat, nullable=False, server_default="{}"),
        sa.Column("resolution", sa.String(24), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    for table in [
        "sync_conflicts",
        "sync_operations",
        "bodyweight_logs",
        "workout_notes",
        "workout_sets",
        "workout_exercises",
        "workout_sessions",
        "routine_exercises",
        "routine_days",
        "routines",
        "favorite_exercises",
        "exercise_alternatives",
        "exercise_muscles",
        "exercises",
        "equipment",
        "muscle_groups",
        "password_reset_tokens",
        "auth_sessions",
        "user_preferences",
        "users",
    ]:
        op.drop_table(table)
