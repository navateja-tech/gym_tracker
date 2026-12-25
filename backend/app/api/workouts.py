from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.database.session import get_db
from app.models.user import User
from app.models.workout import BodyweightLog, WorkoutExercise, WorkoutSession, WorkoutSet
from app.schemas.domain import (
    BodyweightLogIn,
    BodyweightLogOut,
    WorkoutSessionCreate,
    WorkoutSessionOut,
    WorkoutSessionUpdate,
)

router = APIRouter(prefix="/api/v1/workouts", tags=["Workouts"])


def _load_session(db: Session, session_id: uuid.UUID, user_id: uuid.UUID) -> WorkoutSession:
    session = db.scalars(
        select(WorkoutSession)
        .options(joinedload(WorkoutSession.exercises).joinedload(WorkoutExercise.sets))
        .where(
            WorkoutSession.id == session_id,
            WorkoutSession.user_id == user_id,
            WorkoutSession.deleted_at.is_(None),
        )
    ).unique().one_or_none()
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Workout session not found.")
    return session


@router.get("", response_model=list[WorkoutSessionOut])
def list_workouts(
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(WorkoutSession)
        .options(joinedload(WorkoutSession.exercises).joinedload(WorkoutExercise.sets))
        .where(WorkoutSession.user_id == current_user.id, WorkoutSession.deleted_at.is_(None))
        .order_by(WorkoutSession.workout_date.desc(), WorkoutSession.started_at.desc())
        .limit(limit)
    )
    if status_filter:
        stmt = stmt.where(WorkoutSession.status == status_filter)
    sessions = db.scalars(stmt).unique().all()
    if search:
        q = search.strip().lower()
        sessions = [
            s
            for s in sessions
            if q in s.name.lower() or any(q in we.exercise_name_snapshot.lower() for we in s.exercises)
        ]
    return [WorkoutSessionOut.model_validate(s) for s in sessions]


@router.get("/{session_id}", response_model=WorkoutSessionOut)
def get_workout(
    session_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return WorkoutSessionOut.model_validate(_load_session(db, session_id, current_user.id))


@router.post("", response_model=WorkoutSessionOut, status_code=status.HTTP_201_CREATED)
def create_workout(
    payload: WorkoutSessionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.idempotency_key:
        existing = db.scalar(
            select(WorkoutSession).where(
                WorkoutSession.user_id == current_user.id,
                WorkoutSession.idempotency_key == payload.idempotency_key,
            )
        )
        if existing:
            return WorkoutSessionOut.model_validate(_load_session(db, existing.id, current_user.id))

    now = datetime.now(timezone.utc)
    session = WorkoutSession(
        id=payload.id or uuid.uuid4(),
        user_id=current_user.id,
        routine_id=payload.routine_id,
        routine_day_id=payload.routine_day_id,
        name=payload.name.strip(),
        status="in_progress",
        workout_date=payload.workout_date or now.date(),
        started_at=now,
        notes=payload.notes,
        idempotency_key=payload.idempotency_key,
    )
    db.add(session)
    db.flush()

    for ex_idx, ex_in in enumerate(payload.exercises):
        we = WorkoutExercise(
            id=ex_in.id or uuid.uuid4(),
            session_id=session.id,
            exercise_id=ex_in.exercise_id,
            exercise_name_snapshot=ex_in.exercise_name_snapshot,
            primary_muscle_snapshot=ex_in.primary_muscle_snapshot,
            equipment_snapshot=ex_in.equipment_snapshot,
            tracking_type_snapshot=ex_in.tracking_type_snapshot,
            weight_convention_snapshot=ex_in.weight_convention_snapshot,
            section_label=ex_in.section_label,
            order_index=ex_in.order_index if ex_in.order_index else ex_idx,
            is_warmup=ex_in.is_warmup,
            is_skipped=ex_in.is_skipped,
            is_completed=ex_in.is_completed,
            target_sets=ex_in.target_sets,
            target_min_reps=ex_in.target_min_reps,
            target_max_reps=ex_in.target_max_reps,
            rest_seconds=ex_in.rest_seconds,
            weight_increment_kg=ex_in.weight_increment_kg,
            superset_group=ex_in.superset_group,
            notes=ex_in.notes,
        )
        db.add(we)
        db.flush()
        for s_idx, s_in in enumerate(ex_in.sets):
            db.add(
                WorkoutSet(
                    id=s_in.id or uuid.uuid4(),
                    workout_exercise_id=we.id,
                    set_number=s_in.set_number or (s_idx + 1),
                    set_type=s_in.set_type,
                    weight_kg=s_in.weight_kg,
                    reps=s_in.reps,
                    duration_seconds=s_in.duration_seconds,
                    distance_meters=s_in.distance_meters,
                    band_level=s_in.band_level,
                    side=s_in.side,
                    rpe=s_in.rpe,
                    rir=s_in.rir,
                    rest_seconds_actual=s_in.rest_seconds_actual,
                    is_completed=s_in.is_completed,
                    completed_at=s_in.completed_at,
                )
            )

    db.commit()
    return WorkoutSessionOut.model_validate(_load_session(db, session.id, current_user.id))


@router.patch("/{session_id}", response_model=WorkoutSessionOut)
def update_workout(
    session_id: uuid.UUID,
    payload: WorkoutSessionUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = _load_session(db, session_id, current_user.id)
    now = datetime.now(timezone.utc)
    data = payload.model_dump(exclude_unset=True)
    exercises_in = data.pop("exercises", None)

    for k, v in data.items():
        setattr(session, k, v)
    if payload.status == "completed" and session.ended_at is None:
        session.ended_at = now
        if session.duration_seconds is None:
            started = session.started_at if session.started_at.tzinfo else session.started_at.replace(tzinfo=timezone.utc)
            session.duration_seconds = max(0, int((now - started).total_seconds()) - session.total_paused_seconds)

    if exercises_in is not None:
        for oe in list(session.exercises):
            db.delete(oe)
        db.flush()
        for ex_idx, ex_in in enumerate(exercises_in):
            we = WorkoutExercise(
                id=ex_in.get("id") or uuid.uuid4(),
                session_id=session.id,
                exercise_id=ex_in["exercise_id"],
                exercise_name_snapshot=ex_in["exercise_name_snapshot"],
                primary_muscle_snapshot=ex_in.get("primary_muscle_snapshot", ""),
                equipment_snapshot=ex_in.get("equipment_snapshot", ""),
                tracking_type_snapshot=ex_in.get("tracking_type_snapshot", "weight_reps"),
                weight_convention_snapshot=ex_in.get("weight_convention_snapshot", "total"),
                section_label=ex_in.get("section_label", "Main"),
                order_index=ex_in.get("order_index", ex_idx),
                is_warmup=bool(ex_in.get("is_warmup", False)),
                is_skipped=bool(ex_in.get("is_skipped", False)),
                is_completed=bool(ex_in.get("is_completed", False)),
                target_sets=int(ex_in.get("target_sets", 3)),
                target_min_reps=ex_in.get("target_min_reps"),
                target_max_reps=ex_in.get("target_max_reps"),
                rest_seconds=int(ex_in.get("rest_seconds", 90)),
                weight_increment_kg=float(ex_in.get("weight_increment_kg", 2.5)),
                superset_group=ex_in.get("superset_group"),
                notes=ex_in.get("notes", ""),
            )
            db.add(we)
            db.flush()
            for s_idx, s_in in enumerate(ex_in.get("sets", [])):
                db.add(
                    WorkoutSet(
                        id=s_in.get("id") or uuid.uuid4(),
                        workout_exercise_id=we.id,
                        set_number=s_in.get("set_number", s_idx + 1),
                        set_type=s_in.get("set_type", "working"),
                        weight_kg=s_in.get("weight_kg"),
                        reps=s_in.get("reps"),
                        duration_seconds=s_in.get("duration_seconds"),
                        distance_meters=s_in.get("distance_meters"),
                        band_level=s_in.get("band_level"),
                        side=s_in.get("side"),
                        rpe=s_in.get("rpe"),
                        rir=s_in.get("rir"),
                        rest_seconds_actual=s_in.get("rest_seconds_actual"),
                        is_completed=bool(s_in.get("is_completed", False)),
                        completed_at=s_in.get("completed_at"),
                    )
                )

    session.version += 1
    session.updated_at = now
    db.commit()
    return WorkoutSessionOut.model_validate(_load_session(db, session.id, current_user.id))


@router.delete("/{session_id}")
def delete_workout(
    session_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = _load_session(db, session_id, current_user.id)
    session.deleted_at = datetime.now(timezone.utc)
    session.version += 1
    db.commit()
    return {"status": "deleted", "id": str(session_id)}


@router.get("/bodyweight/logs", response_model=list[BodyweightLogOut])
def list_bodyweight_logs(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(BodyweightLog)
        .where(BodyweightLog.user_id == current_user.id, BodyweightLog.deleted_at.is_(None))
        .order_by(BodyweightLog.log_date.desc())
    ).all()
    return [BodyweightLogOut.model_validate(r) for r in rows]


@router.post("/bodyweight/logs", response_model=BodyweightLogOut, status_code=status.HTTP_201_CREATED)
def add_bodyweight_log(
    payload: BodyweightLogIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    log = BodyweightLog(
        id=payload.id or uuid.uuid4(),
        user_id=current_user.id,
        log_date=payload.log_date,
        weight_kg=payload.weight_kg,
        notes=payload.notes,
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return BodyweightLogOut.model_validate(log)
