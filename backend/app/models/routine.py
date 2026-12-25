from __future__ import annotations

import uuid

from sqlalchemy import Boolean, ForeignKey, Integer, Numeric, SmallInteger, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.base import GUID, JSONBCompat, SyncMetaMixin, new_uuid


class Routine(Base, SyncMetaMixin):
    __tablename__ = "routines"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_template: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    source_template_key: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)

    days: Mapped[list["RoutineDay"]] = relationship(
        back_populates="routine",
        cascade="all, delete-orphan",
        order_by="RoutineDay.weekday",
    )


class RoutineDay(Base, SyncMetaMixin):
    __tablename__ = "routine_days"
    __table_args__ = (UniqueConstraint("routine_id", "weekday", name="uq_routine_day_weekday"),)

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    routine_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("routines.id", ondelete="CASCADE"), index=True, nullable=False
    )
    weekday: Mapped[int] = mapped_column(SmallInteger, nullable=False)  # 0=Mon..6=Sun
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    is_rest_day: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    linked_day_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")

    routine: Mapped[Routine] = relationship(back_populates="days")
    exercises: Mapped[list["RoutineExercise"]] = relationship(
        back_populates="day",
        cascade="all, delete-orphan",
        order_by="RoutineExercise.order_index",
    )


class RoutineExercise(Base, SyncMetaMixin):
    __tablename__ = "routine_exercises"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    routine_day_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("routine_days.id", ondelete="CASCADE"), index=True, nullable=False
    )
    exercise_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("exercises.id"), index=True, nullable=False
    )
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    section_label: Mapped[str] = mapped_column(String(60), nullable=False, default="Main")
    is_warmup: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    target_sets: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=3)
    target_min_reps: Mapped[int | None] = mapped_column(SmallInteger, nullable=True, default=8)
    target_max_reps: Mapped[int | None] = mapped_column(SmallInteger, nullable=True, default=12)
    target_duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_weight_kg: Mapped[float | None] = mapped_column(Numeric(8, 2), nullable=True)
    rest_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=90)
    weight_increment_kg: Mapped[float] = mapped_column(Numeric(6, 2), nullable=False, default=2.5)
    superset_group: Mapped[str | None] = mapped_column(String(32), nullable=True)
    notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    alternative_exercise_ids: Mapped[list] = mapped_column(JSONBCompat, nullable=False, default=list)

    day: Mapped[RoutineDay] = relationship(back_populates="exercises")
