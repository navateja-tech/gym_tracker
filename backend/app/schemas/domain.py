from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field


class ExerciseBase(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    aliases: list[str] = Field(default_factory=list)
    primary_muscle_id: str = Field(min_length=1, max_length=64)
    secondary_muscle_ids: list[str] = Field(default_factory=list)
    equipment_id: str = Field(min_length=1, max_length=64)
    tracking_type: str = Field(default="weight_reps")
    weight_convention: str = Field(default="total")
    description: str = ""
    instructions: str = ""
    alternative_exercise_ids: list[uuid.UUID] = Field(default_factory=list)


class ExerciseCreate(ExerciseBase):
    pass


class ExerciseUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    aliases: Optional[list[str]] = None
    primary_muscle_id: Optional[str] = None
    secondary_muscle_ids: Optional[list[str]] = None
    equipment_id: Optional[str] = None
    tracking_type: Optional[str] = None
    weight_convention: Optional[str] = None
    description: Optional[str] = None
    instructions: Optional[str] = None
    is_archived: Optional[bool] = None


class ExerciseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: Optional[str] = None
    name: str
    aliases: list[str] = Field(default_factory=list)
    primary_muscle_id: str
    equipment_id: str
    tracking_type: str
    weight_convention: str
    description: str = ""
    instructions: str = ""
    is_custom: bool = False
    is_archived: bool = False
    is_favorite: bool = False
    secondary_muscle_ids: list[str] = Field(default_factory=list)
    alternative_exercise_ids: list[uuid.UUID] = Field(default_factory=list)
    version: int = 1


class RoutineExerciseIn(BaseModel):
    id: Optional[uuid.UUID] = None
    exercise_id: uuid.UUID
    order_index: int = 0
    section_label: str = "Main"
    is_warmup: bool = False
    target_sets: int = Field(default=3, ge=1, le=20)
    target_min_reps: Optional[int] = Field(default=8, ge=1, le=500)
    target_max_reps: Optional[int] = Field(default=12, ge=1, le=500)
    target_duration_seconds: Optional[int] = Field(default=None, ge=1, le=7200)
    target_weight_kg: Optional[float] = Field(default=None, ge=0, le=2000)
    rest_seconds: int = Field(default=90, ge=0, le=900)
    weight_increment_kg: float = Field(default=2.5, gt=0, le=50)
    superset_group: Optional[str] = None
    notes: str = ""
    alternative_exercise_ids: list[str] = Field(default_factory=list)


class RoutineExerciseOut(RoutineExerciseIn):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    routine_day_id: uuid.UUID
    exercise_name: Optional[str] = None
    primary_muscle_id: Optional[str] = None
    equipment_id: Optional[str] = None
    tracking_type: Optional[str] = None
    version: int = 1


class RoutineDayIn(BaseModel):
    weekday: int = Field(ge=0, le=6)
    name: str = Field(min_length=1, max_length=160)
    is_rest_day: bool = False
    linked_day_id: Optional[uuid.UUID] = None
    notes: str = ""
    exercises: list[RoutineExerciseIn] = Field(default_factory=list)


class RoutineDayOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    routine_id: uuid.UUID
    weekday: int
    name: str
    is_rest_day: bool
    linked_day_id: Optional[uuid.UUID] = None
    notes: str = ""
    version: int = 1
    exercises: list[RoutineExerciseOut] = Field(default_factory=list)


class RoutineCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str = ""
    is_active: bool = True
    is_template: bool = False
    days: list[RoutineDayIn] = Field(default_factory=list)


class RoutineUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    description: Optional[str] = None
    is_active: Optional[bool] = None
    is_archived: Optional[bool] = None
    is_template: Optional[bool] = None


class RoutineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    description: str = ""
    is_active: bool = False
    is_archived: bool = False
    is_template: bool = False
    source_template_key: Optional[str] = None
    version: int = 1
    created_at: datetime
    updated_at: datetime
    days: list[RoutineDayOut] = Field(default_factory=list)


class WorkoutSetIn(BaseModel):
    id: Optional[uuid.UUID] = None
    set_number: int = Field(default=1, ge=1)
    set_type: str = Field(default="working", pattern="^(working|warmup|drop|failure)$")
    weight_kg: Optional[float] = Field(default=None, ge=0, le=2000)
    reps: Optional[int] = Field(default=None, ge=0, le=2000)
    duration_seconds: Optional[int] = Field(default=None, ge=0, le=86400)
    distance_meters: Optional[float] = Field(default=None, ge=0, le=500000)
    band_level: Optional[str] = None
    side: Optional[str] = Field(default=None, pattern="^(both|left|right)$")
    rpe: Optional[float] = Field(default=None, ge=1, le=10)
    rir: Optional[int] = Field(default=None, ge=0, le=10)
    rest_seconds_actual: Optional[int] = Field(default=None, ge=0, le=3600)
    is_completed: bool = False
    completed_at: Optional[datetime] = None


class WorkoutSetOut(WorkoutSetIn):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workout_exercise_id: uuid.UUID
    is_pr: bool = False
    version: int = 1


class WorkoutExerciseIn(BaseModel):
    id: Optional[uuid.UUID] = None
    exercise_id: uuid.UUID
    exercise_name_snapshot: str
    primary_muscle_snapshot: str = ""
    equipment_snapshot: str = ""
    tracking_type_snapshot: str = "weight_reps"
    weight_convention_snapshot: str = "total"
    section_label: str = "Main"
    order_index: int = 0
    is_warmup: bool = False
    is_skipped: bool = False
    is_completed: bool = False
    target_sets: int = 3
    target_min_reps: Optional[int] = 8
    target_max_reps: Optional[int] = 12
    rest_seconds: int = 90
    weight_increment_kg: float = 2.5
    superset_group: Optional[str] = None
    notes: str = ""
    sets: list[WorkoutSetIn] = Field(default_factory=list)


class WorkoutExerciseOut(WorkoutExerciseIn):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    session_id: uuid.UUID
    version: int = 1
    sets: list[WorkoutSetOut] = Field(default_factory=list)


class WorkoutSessionCreate(BaseModel):
    id: Optional[uuid.UUID] = None
    routine_id: Optional[uuid.UUID] = None
    routine_day_id: Optional[uuid.UUID] = None
    name: str = Field(min_length=1, max_length=160)
    workout_date: Optional[date] = None
    notes: str = ""
    idempotency_key: Optional[str] = None
    exercises: list[WorkoutExerciseIn] = Field(default_factory=list)


class WorkoutSessionUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    status: Optional[str] = Field(default=None, pattern="^(in_progress|paused|completed|discarded)$")
    workout_date: Optional[date] = None
    notes: Optional[str] = None
    ended_at: Optional[datetime] = None
    duration_seconds: Optional[int] = Field(default=None, ge=0)
    total_paused_seconds: Optional[int] = Field(default=None, ge=0)
    exercises: Optional[list[WorkoutExerciseIn]] = None


class WorkoutSessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    routine_id: Optional[uuid.UUID] = None
    routine_day_id: Optional[uuid.UUID] = None
    name: str
    status: str
    workout_date: date
    started_at: datetime
    paused_at: Optional[datetime] = None
    total_paused_seconds: int = 0
    ended_at: Optional[datetime] = None
    duration_seconds: Optional[int] = None
    notes: str = ""
    version: int = 1
    created_at: datetime
    updated_at: datetime
    exercises: list[WorkoutExerciseOut] = Field(default_factory=list)


class BodyweightLogIn(BaseModel):
    id: Optional[uuid.UUID] = None
    log_date: date
    weight_kg: float = Field(gt=0, le=500)
    notes: str = ""


class BodyweightLogOut(BodyweightLogIn):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    version: int = 1


class SyncOperationIn(BaseModel):
    idempotency_key: str = Field(min_length=4, max_length=128)
    entity_type: str
    entity_id: uuid.UUID
    operation: str = Field(pattern="^(upsert|delete)$")
    base_version: int = Field(default=0, ge=0)
    payload: dict[str, Any] = Field(default_factory=dict)


class SyncPushRequest(BaseModel):
    operations: list[SyncOperationIn] = Field(default_factory=list)


class SyncConflictResolveRequest(BaseModel):
    resolution: str = Field(pattern="^(keep_local|keep_server)$")
