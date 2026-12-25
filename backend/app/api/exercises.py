from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.session import get_db
from app.models.exercise import (
    Equipment,
    Exercise,
    ExerciseAlternative,
    ExerciseMuscle,
    FavoriteExercise,
    MuscleGroup,
)
from app.models.user import User
from app.schemas.domain import ExerciseCreate, ExerciseOut, ExerciseUpdate

router = APIRouter(prefix="/api/v1/exercises", tags=["Exercises"])


@router.get("/metadata")
def get_exercise_metadata(db: Session = Depends(get_db)) -> dict:
    muscles = db.scalars(select(MuscleGroup).order_by(MuscleGroup.category, MuscleGroup.name)).all()
    equipment = db.scalars(select(Equipment).order_by(Equipment.name)).all()
    return {
        "muscle_groups": [{"id": m.id, "name": m.name, "category": m.category} for m in muscles],
        "equipment": [{"id": e.id, "name": e.name} for e in equipment],
    }


@router.get("", response_model=list[ExerciseOut])
def list_exercises(
    search: str | None = Query(default=None),
    muscle_id: str | None = Query(default=None),
    equipment_id: str | None = Query(default=None),
    tracking_type: str | None = Query(default=None),
    favorites_only: bool = Query(default=False),
    include_archived: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Exercise).where(
        or_(Exercise.owner_user_id.is_(None), Exercise.owner_user_id == current_user.id),
        Exercise.deleted_at.is_(None),
    )
    if not include_archived:
        stmt = stmt.where(Exercise.is_archived.is_(False))
    if muscle_id:
        stmt = stmt.where(Exercise.primary_muscle_id == muscle_id)
    if equipment_id:
        stmt = stmt.where(Exercise.equipment_id == equipment_id)
    if tracking_type:
        stmt = stmt.where(Exercise.tracking_type == tracking_type)

    exercises = db.scalars(stmt.order_by(Exercise.name)).all()

    fav_ids = {
        f.exercise_id
        for f in db.scalars(select(FavoriteExercise).where(FavoriteExercise.user_id == current_user.id)).all()
    }
    sec_rows = db.scalars(select(ExerciseMuscle)).all()
    sec_map: dict[uuid.UUID, list[str]] = {}
    for row in sec_rows:
        sec_map.setdefault(row.exercise_id, []).append(row.muscle_group_id)

    alt_rows = db.scalars(select(ExerciseAlternative)).all()
    alt_map: dict[uuid.UUID, list[uuid.UUID]] = {}
    for row in alt_rows:
        alt_map.setdefault(row.exercise_id, []).append(row.alternative_exercise_id)

    q = (search or "").strip().lower()
    out: list[ExerciseOut] = []
    for ex in exercises:
        if favorites_only and ex.id not in fav_ids:
            continue
        if q:
            aliases = ex.aliases if isinstance(ex.aliases, list) else []
            haystack = " ".join([ex.name, ex.primary_muscle_id, ex.equipment_id, *aliases]).lower()
            if q not in haystack:
                continue
        out.append(
            ExerciseOut(
                id=ex.id,
                slug=ex.slug,
                name=ex.name,
                aliases=ex.aliases or [],
                primary_muscle_id=ex.primary_muscle_id,
                equipment_id=ex.equipment_id,
                tracking_type=ex.tracking_type,
                weight_convention=ex.weight_convention,
                description=ex.description,
                instructions=ex.instructions,
                is_custom=ex.is_custom,
                is_archived=ex.is_archived,
                is_favorite=ex.id in fav_ids,
                secondary_muscle_ids=sec_map.get(ex.id, []),
                alternative_exercise_ids=alt_map.get(ex.id, []),
                version=ex.version,
            )
        )
    return out


@router.post("", response_model=ExerciseOut, status_code=status.HTTP_201_CREATED)
def create_custom_exercise(
    payload: ExerciseCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ex = Exercise(
        owner_user_id=current_user.id,
        name=payload.name.strip(),
        aliases=payload.aliases,
        primary_muscle_id=payload.primary_muscle_id,
        equipment_id=payload.equipment_id,
        tracking_type=payload.tracking_type,
        weight_convention=payload.weight_convention,
        description=payload.description,
        instructions=payload.instructions,
        is_custom=True,
    )
    db.add(ex)
    db.flush()
    for sec in payload.secondary_muscle_ids:
        db.add(ExerciseMuscle(exercise_id=ex.id, muscle_group_id=sec, role="secondary"))
    for alt_id in payload.alternative_exercise_ids:
        db.add(ExerciseAlternative(exercise_id=ex.id, alternative_exercise_id=alt_id))
    db.commit()
    db.refresh(ex)
    return ExerciseOut(
        id=ex.id,
        name=ex.name,
        aliases=ex.aliases or [],
        primary_muscle_id=ex.primary_muscle_id,
        equipment_id=ex.equipment_id,
        tracking_type=ex.tracking_type,
        weight_convention=ex.weight_convention,
        description=ex.description,
        instructions=ex.instructions,
        is_custom=True,
        is_archived=False,
        is_favorite=False,
        secondary_muscle_ids=payload.secondary_muscle_ids,
        alternative_exercise_ids=payload.alternative_exercise_ids,
        version=ex.version,
    )


@router.patch("/{exercise_id}", response_model=ExerciseOut)
def update_custom_exercise(
    exercise_id: uuid.UUID,
    payload: ExerciseUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ex = db.get(Exercise, exercise_id)
    if not ex or ex.owner_user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Custom exercise not found.")

    data = payload.model_dump(exclude_unset=True)
    sec_ids = data.pop("secondary_muscle_ids", None)
    for k, v in data.items():
        setattr(ex, k, v)
    if sec_ids is not None:
        old_secs = db.scalars(select(ExerciseMuscle).where(ExerciseMuscle.exercise_id == ex.id)).all()
        for os_row in old_secs:
            db.delete(os_row)
        for sec in sec_ids:
            db.add(ExerciseMuscle(exercise_id=ex.id, muscle_group_id=sec, role="secondary"))
    ex.version += 1
    db.commit()
    db.refresh(ex)
    return ExerciseOut(
        id=ex.id,
        name=ex.name,
        aliases=ex.aliases or [],
        primary_muscle_id=ex.primary_muscle_id,
        equipment_id=ex.equipment_id,
        tracking_type=ex.tracking_type,
        weight_convention=ex.weight_convention,
        description=ex.description,
        instructions=ex.instructions,
        is_custom=ex.is_custom,
        is_archived=ex.is_archived,
        is_favorite=False,
        secondary_muscle_ids=sec_ids or [],
        version=ex.version,
    )


@router.post("/{exercise_id}/favorite")
def toggle_favorite(
    exercise_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = db.get(FavoriteExercise, (current_user.id, exercise_id))
    if existing:
        db.delete(existing)
        db.commit()
        return {"exercise_id": str(exercise_id), "is_favorite": False}
    db.add(FavoriteExercise(user_id=current_user.id, exercise_id=exercise_id))
    db.commit()
    return {"exercise_id": str(exercise_id), "is_favorite": True}
