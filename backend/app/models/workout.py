from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, SmallInteger, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.base import GUID, SyncMetaMixin, new_uuid, utcnow


class WorkoutSession(Base, SyncMetaMixin):
    __tablename__ = "workout_sessions"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    routine_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    routine_day_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="in_progress", index=True)
    workout_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    total_paused_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    idempotency_key: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)

    exercises: Mapped[list["WorkoutExercise"]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="WorkoutExercise.order_index",
    )


class WorkoutExercise(Base, SyncMetaMixin):
    __tablename__ = "workout_exercises"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    session_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("workout_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    exercise_id: Mapped[uuid.UUID] = mapped_column(GUID(), index=True, nullable=False)
    exercise_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    primary_muscle_snapshot: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    equipment_snapshot: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    tracking_type_snapshot: Mapped[str] = mapped_column(String(40), nullable=False, default="weight_reps")
    weight_convention_snapshot: Mapped[str] = mapped_column(String(40), nullable=False, default="total")
    section_label: Mapped[str] = mapped_column(String(60), nullable=False, default="Main")
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_warmup: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_skipped: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    target_sets: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=3)
    target_min_reps: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    target_max_reps: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    rest_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=90)
    weight_increment_kg: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False, default=2.5)
    superset_group: Mapped[str | None] = mapped_column(String(32), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")

    session: Mapped[WorkoutSession] = relationship(back_populates="exercises")
    sets: Mapped[list["WorkoutSet"]] = relationship(
        back_populates="workout_exercise",
        cascade="all, delete-orphan",
        order_by="WorkoutSet.set_number",
    )


class WorkoutSet(Base, SyncMetaMixin):
    __tablename__ = "workout_sets"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    workout_exercise_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("workout_exercises.id", ondelete="CASCADE"), index=True, nullable=False
    )
    set_number: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    set_type: Mapped[str] = mapped_column(String(20), nullable=False, default="working")
    weight_kg: Mapped[float | None] = mapped_column(Numeric(8, 2), nullable=True)
    reps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    distance_meters: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    band_level: Mapped[str | None] = mapped_column(String(40), nullable=True)
    side: Mapped[str | None] = mapped_column(String(16), nullable=True)
    rpe: Mapped[float | None] = mapped_column(Numeric(3, 1), nullable=True)
    rir: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    rest_seconds_actual: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_pr: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    workout_exercise: Mapped[WorkoutExercise] = relationship(back_populates="sets")


class WorkoutNote(Base):
    __tablename__ = "workout_notes"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    session_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("workout_sessions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class BodyweightLog(Base, SyncMetaMixin):
    __tablename__ = "bodyweight_logs"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    log_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    weight_kg: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
