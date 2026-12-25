from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database.session import Base
from app.models.base import GUID, JSONBCompat, SyncMetaMixin, new_uuid, utcnow


class MuscleGroup(Base):
    __tablename__ = "muscle_groups"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    category: Mapped[str] = mapped_column(String(40), nullable=False, index=True)


class Equipment(Base):
    __tablename__ = "equipment"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)


class Exercise(Base, SyncMetaMixin):
    __tablename__ = "exercises"

    id: Mapped[uuid.UUID] = mapped_column(GUID(), primary_key=True, default=new_uuid)
    slug: Mapped[str | None] = mapped_column(String(120), unique=True, index=True, nullable=True)
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False, index=True)
    aliases: Mapped[list] = mapped_column(JSONBCompat, nullable=False, default=list)
    primary_muscle_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("muscle_groups.id"), index=True, nullable=False
    )
    equipment_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("equipment.id"), index=True, nullable=False
    )
    tracking_type: Mapped[str] = mapped_column(String(40), nullable=False, default="weight_reps")
    weight_convention: Mapped[str] = mapped_column(String(40), nullable=False, default="total")
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    instructions: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_custom: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class ExerciseMuscle(Base):
    __tablename__ = "exercise_muscles"

    exercise_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True
    )
    muscle_group_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("muscle_groups.id"), primary_key=True
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False, default="secondary")


class ExerciseAlternative(Base):
    __tablename__ = "exercise_alternatives"

    exercise_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True
    )
    alternative_exercise_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True
    )


class FavoriteExercise(Base):
    __tablename__ = "favorite_exercises"

    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    exercise_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("exercises.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
