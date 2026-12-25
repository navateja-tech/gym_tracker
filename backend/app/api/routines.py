from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.database.seed import load_predefined_routine_for_user
from app.database.session import get_db
from app.models.exercise import Exercise
from app.models.routine import Routine, RoutineDay, RoutineExercise
from app.models.user import User
from app.schemas.domain import (
    RoutineCreate,
    RoutineDayIn,
    RoutineDayOut,
    RoutineExerciseOut,
    RoutineOut,
    RoutineUpdate,
)

router = APIRouter(prefix="/api/v1/routines", tags=["Routines"])


def _serialize_routine(db: Session, routine: Routine) -> RoutineOut:
    exercise_ids = {re.exercise_id for d in routine.days for re in d.exercises}
    ex_map = {}
    if exercise_ids:
        for ex in db.scalars(select(Exercise).where(Exercise.id.in_(exercise_ids))).all():
            ex_map[ex.id] = ex

    days_out: list[RoutineDayOut] = []
    for d in sorted(routine.days, key=lambda x: x.weekday):
        if d.deleted_at is not None:
            continue
        exs_out: list[RoutineExerciseOut] = []
        for re in sorted(d.exercises, key=lambda x: x.order_index):
            if re.deleted_at is not None:
                continue
            ex_ref = ex_map.get(re.exercise_id)
            exs_out.append(
                RoutineExerciseOut(
                    id=re.id,
                    routine_day_id=re.routine_day_id,
                    exercise_id=re.exercise_id,
                    order_index=re.order_index,
                    section_label=re.section_label,
                    is_warmup=re.is_warmup,
                    target_sets=re.target_sets,
                    target_min_reps=re.target_min_reps,
                    target_max_reps=re.target_max_reps,
                    target_duration_seconds=re.target_duration_seconds,
                    target_weight_kg=float(re.target_weight_kg) if re.target_weight_kg is not None else None,
                    rest_seconds=re.rest_seconds,
                    weight_increment_kg=float(re.weight_increment_kg),
                    superset_group=re.superset_group,
                    notes=re.notes,
                    alternative_exercise_ids=re.alternative_exercise_ids or [],
                    exercise_name=ex_ref.name if ex_ref else None,
                    primary_muscle_id=ex_ref.primary_muscle_id if ex_ref else None,
                    equipment_id=ex_ref.equipment_id if ex_ref else None,
                    tracking_type=ex_ref.tracking_type if ex_ref else None,
                    version=re.version,
                )
            )
        days_out.append(
            RoutineDayOut(
                id=d.id,
                routine_id=d.routine_id,
                weekday=d.weekday,
                name=d.name,
                is_rest_day=d.is_rest_day,
                linked_day_id=d.linked_day_id,
                notes=d.notes,
                version=d.version,
                exercises=exs_out,
            )
        )

    return RoutineOut(
        id=routine.id,
        name=routine.name,
        description=routine.description,
        is_active=routine.is_active,
        is_archived=routine.is_archived,
        is_template=routine.is_template,
        source_template_key=routine.source_template_key,
        version=routine.version,
        created_at=routine.created_at,
        updated_at=routine.updated_at,
        days=days_out,
    )


@router.get("", response_model=list[RoutineOut])
def list_routines(
    include_archived: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Routine)
        .options(joinedload(Routine.days).joinedload(RoutineDay.exercises))
        .where(Routine.user_id == current_user.id, Routine.deleted_at.is_(None))
        .order_by(Routine.is_active.desc(), Routine.updated_at.desc())
    )
    if not include_archived:
        stmt = stmt.where(Routine.is_archived.is_(False))
    routines = db.scalars(stmt).unique().all()
    return [_serialize_routine(db, r) for r in routines]


@router.post("/load-predefined", response_model=RoutineOut)
def load_predefined(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    routine = load_predefined_routine_for_user(db, current_user.id)
    stmt = (
        select(Routine)
        .options(joinedload(Routine.days).joinedload(RoutineDay.exercises))
        .where(Routine.id == routine.id)
    )
    loaded = db.scalars(stmt).unique().one()
    return _serialize_routine(db, loaded)


@router.post("", response_model=RoutineOut, status_code=status.HTTP_201_CREATED)
def create_routine(
    payload: RoutineCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.is_active:
        for r in db.scalars(
            select(Routine).where(Routine.user_id == current_user.id, Routine.is_active.is_(True))
        ).all():
            r.is_active = False

    routine = Routine(
        user_id=current_user.id,
        name=payload.name.strip(),
        description=payload.description,
        is_active=payload.is_active,
        is_template=payload.is_template,
    )
    db.add(routine)
    db.flush()

    day_map = {d.weekday: d for d in payload.days}
    default_names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    for weekday in range(7):
        d_in = day_map.get(weekday)
        day = RoutineDay(
            routine_id=routine.id,
            weekday=weekday,
            name=d_in.name if d_in else default_names[weekday],
            is_rest_day=d_in.is_rest_day if d_in else True,
            notes=d_in.notes if d_in else "",
        )
        db.add(day)
        db.flush()
        if d_in:
            for idx, ex_in in enumerate(d_in.exercises):
                db.add(
                    RoutineExercise(
                        routine_day_id=day.id,
                        exercise_id=ex_in.exercise_id,
                        order_index=idx,
                        section_label=ex_in.section_label,
                        is_warmup=ex_in.is_warmup,
                        target_sets=ex_in.target_sets,
                        target_min_reps=ex_in.target_min_reps,
                        target_max_reps=ex_in.target_max_reps,
                        target_duration_seconds=ex_in.target_duration_seconds,
                        target_weight_kg=ex_in.target_weight_kg,
                        rest_seconds=ex_in.rest_seconds,
                        weight_increment_kg=ex_in.weight_increment_kg,
                        superset_group=ex_in.superset_group,
                        notes=ex_in.notes,
                        alternative_exercise_ids=ex_in.alternative_exercise_ids,
                    )
                )

    db.commit()
    loaded = db.scalars(
        select(Routine).options(joinedload(Routine.days).joinedload(RoutineDay.exercises)).where(Routine.id == routine.id)
    ).unique().one()
    return _serialize_routine(db, loaded)


@router.patch("/{routine_id}", response_model=RoutineOut)
def update_routine(
    routine_id: uuid.UUID,
    payload: RoutineUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    routine = db.get(Routine, routine_id)
    if not routine or routine.user_id != current_user.id or routine.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routine not found.")

    data = payload.model_dump(exclude_unset=True)
    if data.get("is_active") is True:
        for r in db.scalars(
            select(Routine).where(Routine.user_id == current_user.id, Routine.is_active.is_(True))
        ).all():
            r.is_active = False
    for k, v in data.items():
        setattr(routine, k, v)
    routine.version += 1
    db.commit()

    loaded = db.scalars(
        select(Routine).options(joinedload(Routine.days).joinedload(RoutineDay.exercises)).where(Routine.id == routine.id)
    ).unique().one()
    return _serialize_routine(db, loaded)


@router.put("/{routine_id}/days/{weekday}", response_model=RoutineOut)
def replace_routine_day(
    routine_id: uuid.UUID,
    weekday: int,
    payload: RoutineDayIn,
    apply_to_linked: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    routine = db.get(Routine, routine_id)
    if not routine or routine.user_id != current_user.id or routine.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routine not found.")

    day = db.scalar(
        select(RoutineDay).where(RoutineDay.routine_id == routine.id, RoutineDay.weekday == weekday)
    )
    if not day:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routine day not found.")

    targets = [day]
    if apply_to_linked and day.linked_day_id:
        linked = db.get(RoutineDay, day.linked_day_id)
        if linked:
            targets.append(linked)

    for target_day in targets:
        target_day.name = payload.name
        target_day.is_rest_day = payload.is_rest_day
        target_day.notes = payload.notes
        target_day.version += 1
        old_exs = db.scalars(select(RoutineExercise).where(RoutineExercise.routine_day_id == target_day.id)).all()
        for oe in old_exs:
            db.delete(oe)
        db.flush()
        for idx, ex_in in enumerate(payload.exercises):
            db.add(
                RoutineExercise(
                    routine_day_id=target_day.id,
                    exercise_id=ex_in.exercise_id,
                    order_index=idx,
                    section_label=ex_in.section_label,
                    is_warmup=ex_in.is_warmup,
                    target_sets=ex_in.target_sets,
                    target_min_reps=ex_in.target_min_reps,
                    target_max_reps=ex_in.target_max_reps,
                    target_duration_seconds=ex_in.target_duration_seconds,
                    target_weight_kg=ex_in.target_weight_kg,
                    rest_seconds=ex_in.rest_seconds,
                    weight_increment_kg=ex_in.weight_increment_kg,
                    superset_group=ex_in.superset_group,
                    notes=ex_in.notes,
                    alternative_exercise_ids=ex_in.alternative_exercise_ids,
                )
            )

    routine.version += 1
    db.commit()

    loaded = db.scalars(
        select(Routine).options(joinedload(Routine.days).joinedload(RoutineDay.exercises)).where(Routine.id == routine.id)
    ).unique().one()
    return _serialize_routine(db, loaded)


@router.post("/{routine_id}/duplicate", response_model=RoutineOut, status_code=status.HTTP_201_CREATED)
def duplicate_routine(
    routine_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    src = db.scalars(
        select(Routine)
        .options(joinedload(Routine.days).joinedload(RoutineDay.exercises))
        .where(Routine.id == routine_id, Routine.user_id == current_user.id)
    ).unique().one_or_none()
    if not src:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routine not found.")

    copy = Routine(
        user_id=current_user.id,
        name=f"{src.name} (Copy)",
        description=src.description,
        is_active=False,
        is_template=src.is_template,
    )
    db.add(copy)
    db.flush()
    for d in src.days:
        new_day = RoutineDay(
            routine_id=copy.id,
            weekday=d.weekday,
            name=d.name,
            is_rest_day=d.is_rest_day,
            notes=d.notes,
        )
        db.add(new_day)
        db.flush()
        for re in d.exercises:
            db.add(
                RoutineExercise(
                    routine_day_id=new_day.id,
                    exercise_id=re.exercise_id,
                    order_index=re.order_index,
                    section_label=re.section_label,
                    is_warmup=re.is_warmup,
                    target_sets=re.target_sets,
                    target_min_reps=re.target_min_reps,
                    target_max_reps=re.target_max_reps,
                    target_duration_seconds=re.target_duration_seconds,
                    target_weight_kg=re.target_weight_kg,
                    rest_seconds=re.rest_seconds,
                    weight_increment_kg=re.weight_increment_kg,
                    superset_group=re.superset_group,
                    notes=re.notes,
                    alternative_exercise_ids=re.alternative_exercise_ids,
                )
            )
    db.commit()
    loaded = db.scalars(
        select(Routine).options(joinedload(Routine.days).joinedload(RoutineDay.exercises)).where(Routine.id == copy.id)
    ).unique().one()
    return _serialize_routine(db, loaded)


@router.delete("/{routine_id}")
def delete_routine(
    routine_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    routine = db.get(Routine, routine_id)
    if not routine or routine.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routine not found.")
    routine.deleted_at = datetime.now(timezone.utc)
    routine.is_active = False
    routine.version += 1
    db.commit()
    return {"status": "deleted", "id": str(routine_id)}
