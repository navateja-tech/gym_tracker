from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models.routine import Routine, RoutineDay, RoutineExercise
from app.models.sync import SyncConflict, SyncOperation
from app.models.workout import BodyweightLog, WorkoutExercise, WorkoutSession, WorkoutSet
from app.schemas.domain import SyncOperationIn


def _serialize_session(s: WorkoutSession) -> dict[str, Any]:
    return {
        "id": str(s.id),
        "routine_id": str(s.routine_id) if s.routine_id else None,
        "routine_day_id": str(s.routine_day_id) if s.routine_day_id else None,
        "name": s.name,
        "status": s.status,
        "workout_date": s.workout_date.isoformat(),
        "started_at": s.started_at.isoformat(),
        "ended_at": s.ended_at.isoformat() if s.ended_at else None,
        "duration_seconds": s.duration_seconds,
        "total_paused_seconds": s.total_paused_seconds,
        "notes": s.notes,
        "version": s.version,
        "updated_at": s.updated_at.isoformat(),
        "deleted_at": s.deleted_at.isoformat() if s.deleted_at else None,
        "exercises": [
            {
                "id": str(we.id),
                "exercise_id": str(we.exercise_id),
                "exercise_name_snapshot": we.exercise_name_snapshot,
                "primary_muscle_snapshot": we.primary_muscle_snapshot,
                "equipment_snapshot": we.equipment_snapshot,
                "tracking_type_snapshot": we.tracking_type_snapshot,
                "weight_convention_snapshot": we.weight_convention_snapshot,
                "section_label": we.section_label,
                "order_index": we.order_index,
                "is_warmup": we.is_warmup,
                "is_skipped": we.is_skipped,
                "is_completed": we.is_completed,
                "target_sets": we.target_sets,
                "target_min_reps": we.target_min_reps,
                "target_max_reps": we.target_max_reps,
                "rest_seconds": we.rest_seconds,
                "weight_increment_kg": float(we.weight_increment_kg),
                "superset_group": we.superset_group,
                "notes": we.notes,
                "version": we.version,
                "sets": [
                    {
                        "id": str(st.id),
                        "set_number": st.set_number,
                        "set_type": st.set_type,
                        "weight_kg": float(st.weight_kg) if st.weight_kg is not None else None,
                        "reps": st.reps,
                        "duration_seconds": st.duration_seconds,
                        "distance_meters": float(st.distance_meters) if st.distance_meters is not None else None,
                        "band_level": st.band_level,
                        "side": st.side,
                        "rpe": float(st.rpe) if st.rpe is not None else None,
                        "rir": st.rir,
                        "rest_seconds_actual": st.rest_seconds_actual,
                        "is_completed": st.is_completed,
                        "completed_at": st.completed_at.isoformat() if st.completed_at else None,
                        "is_pr": st.is_pr,
                        "version": st.version,
                    }
                    for st in we.sets
                    if st.deleted_at is None
                ],
            }
            for we in s.exercises
            if we.deleted_at is None
        ],
    }


def _apply_session_payload(db: Session, user_id: uuid.UUID, session_id: uuid.UUID, payload: dict[str, Any]) -> WorkoutSession:
    from datetime import date as date_cls

    now = datetime.now(timezone.utc)
    existing = db.get(WorkoutSession, session_id)
    if existing and existing.user_id != user_id:
        raise ValueError("Forbidden entity ownership")

    if not existing:
        existing = WorkoutSession(
            id=session_id,
            user_id=user_id,
            name=payload.get("name", "Workout"),
            status=payload.get("status", "in_progress"),
            workout_date=date_cls.fromisoformat(payload["workout_date"]) if payload.get("workout_date") else now.date(),
            started_at=datetime.fromisoformat(payload["started_at"]) if payload.get("started_at") else now,
            version=1,
        )
        db.add(existing)
    else:
        existing.version += 1

    if "name" in payload:
        existing.name = payload["name"]
    if "status" in payload:
        existing.status = payload["status"]
    if payload.get("workout_date"):
        existing.workout_date = date_cls.fromisoformat(payload["workout_date"])
    if "notes" in payload:
        existing.notes = payload["notes"] or ""
    if payload.get("routine_id"):
        existing.routine_id = uuid.UUID(str(payload["routine_id"]))
    if payload.get("routine_day_id"):
        existing.routine_day_id = uuid.UUID(str(payload["routine_day_id"]))
    if payload.get("ended_at"):
        existing.ended_at = datetime.fromisoformat(payload["ended_at"])
    if "duration_seconds" in payload:
        existing.duration_seconds = payload["duration_seconds"]
    if "total_paused_seconds" in payload:
        existing.total_paused_seconds = payload["total_paused_seconds"] or 0
    existing.updated_at = now

    if "exercises" in payload and isinstance(payload["exercises"], list):
        db.flush()
        old_exercises = db.scalars(
            select(WorkoutExercise).where(WorkoutExercise.session_id == existing.id)
        ).all()
        for oe in old_exercises:
            db.delete(oe)
        db.flush()

        for ex_idx, ex_data in enumerate(payload["exercises"]):
            we_id = uuid.UUID(str(ex_data["id"])) if ex_data.get("id") else uuid.uuid4()
            we = WorkoutExercise(
                id=we_id,
                session_id=existing.id,
                exercise_id=uuid.UUID(str(ex_data["exercise_id"])),
                exercise_name_snapshot=ex_data.get("exercise_name_snapshot", "Exercise"),
                primary_muscle_snapshot=ex_data.get("primary_muscle_snapshot", ""),
                equipment_snapshot=ex_data.get("equipment_snapshot", ""),
                tracking_type_snapshot=ex_data.get("tracking_type_snapshot", "weight_reps"),
                weight_convention_snapshot=ex_data.get("weight_convention_snapshot", "total"),
                section_label=ex_data.get("section_label", "Main"),
                order_index=ex_data.get("order_index", ex_idx),
                is_warmup=bool(ex_data.get("is_warmup", False)),
                is_skipped=bool(ex_data.get("is_skipped", False)),
                is_completed=bool(ex_data.get("is_completed", False)),
                target_sets=int(ex_data.get("target_sets", 3)),
                target_min_reps=ex_data.get("target_min_reps"),
                target_max_reps=ex_data.get("target_max_reps"),
                rest_seconds=int(ex_data.get("rest_seconds", 90)),
                weight_increment_kg=float(ex_data.get("weight_increment_kg", 2.5)),
                superset_group=ex_data.get("superset_group"),
                notes=ex_data.get("notes", ""),
            )
            db.add(we)
            db.flush()
            for set_idx, s_data in enumerate(ex_data.get("sets", [])):
                s_id = uuid.UUID(str(s_data["id"])) if s_data.get("id") else uuid.uuid4()
                db.add(
                    WorkoutSet(
                        id=s_id,
                        workout_exercise_id=we.id,
                        set_number=int(s_data.get("set_number", set_idx + 1)),
                        set_type=s_data.get("set_type", "working"),
                        weight_kg=s_data.get("weight_kg"),
                        reps=s_data.get("reps"),
                        duration_seconds=s_data.get("duration_seconds"),
                        distance_meters=s_data.get("distance_meters"),
                        band_level=s_data.get("band_level"),
                        side=s_data.get("side"),
                        rpe=s_data.get("rpe"),
                        rir=s_data.get("rir"),
                        rest_seconds_actual=s_data.get("rest_seconds_actual"),
                        is_completed=bool(s_data.get("is_completed", False)),
                        completed_at=datetime.fromisoformat(s_data["completed_at"])
                        if s_data.get("completed_at")
                        else None,
                        is_pr=bool(s_data.get("is_pr", False)),
                    )
                )

    db.flush()
    return existing


def process_sync_operations(
    db: Session,
    user_id: uuid.UUID,
    operations: list[SyncOperationIn],
) -> dict[str, Any]:
    results = []
    conflicts = []
    now = datetime.now(timezone.utc)

    for op in operations:
        prior = db.scalar(
            select(SyncOperation).where(
                SyncOperation.user_id == user_id,
                SyncOperation.idempotency_key == op.idempotency_key,
            )
        )
        if prior:
            results.append(
                {
                    "idempotency_key": op.idempotency_key,
                    "entity_type": op.entity_type,
                    "entity_id": str(op.entity_id),
                    "status": prior.status,
                    "deduplicated": True,
                }
            )
            continue

        status_str = "applied"
        resp_payload: dict[str, Any] = {}

        if op.entity_type == "workout_session":
            existing = db.get(WorkoutSession, op.entity_id)
            if existing and existing.user_id != user_id:
                status_str = "rejected"
            elif existing and op.base_version > 0 and op.base_version < existing.version:
                status_str = "conflict"
                conflict = SyncConflict(
                    user_id=user_id,
                    entity_type=op.entity_type,
                    entity_id=op.entity_id,
                    client_version=op.base_version,
                    server_version=existing.version,
                    client_payload=op.payload,
                    server_payload=_serialize_session(existing),
                )
                db.add(conflict)
                db.flush()
                conflicts.append(
                    {
                        "id": str(conflict.id),
                        "entity_type": op.entity_type,
                        "entity_id": str(op.entity_id),
                        "client_version": op.base_version,
                        "server_version": existing.version,
                    }
                )
            elif op.operation == "delete":
                if existing:
                    existing.deleted_at = now
                    existing.version += 1
                    existing.updated_at = now
                    resp_payload = {"version": existing.version}
            else:
                updated = _apply_session_payload(db, user_id, op.entity_id, op.payload)
                resp_payload = {"version": updated.version}

        elif op.entity_type == "bodyweight_log":
            from datetime import date as date_cls

            existing = db.get(BodyweightLog, op.entity_id)
            if op.operation == "delete":
                if existing and existing.user_id == user_id:
                    existing.deleted_at = now
                    existing.version += 1
                    existing.updated_at = now
                    resp_payload = {"version": existing.version}
            else:
                if existing and existing.user_id != user_id:
                    status_str = "rejected"
                elif existing and op.base_version > 0 and op.base_version < existing.version:
                    status_str = "conflict"
                    conflict = SyncConflict(
                        user_id=user_id,
                        entity_type=op.entity_type,
                        entity_id=op.entity_id,
                        client_version=op.base_version,
                        server_version=existing.version,
                        client_payload=op.payload,
                        server_payload={
                            "id": str(existing.id),
                            "log_date": existing.log_date.isoformat(),
                            "weight_kg": float(existing.weight_kg),
                            "notes": existing.notes,
                            "version": existing.version,
                        },
                    )
                    db.add(conflict)
                    db.flush()
                    conflicts.append({"id": str(conflict.id), "entity_type": op.entity_type, "entity_id": str(op.entity_id)})
                else:
                    if not existing:
                        existing = BodyweightLog(
                            id=op.entity_id,
                            user_id=user_id,
                            log_date=date_cls.fromisoformat(op.payload["log_date"]),
                            weight_kg=float(op.payload["weight_kg"]),
                            notes=op.payload.get("notes", ""),
                            version=1,
                        )
                        db.add(existing)
                    else:
                        existing.log_date = date_cls.fromisoformat(op.payload["log_date"])
                        existing.weight_kg = float(op.payload["weight_kg"])
                        existing.notes = op.payload.get("notes", "")
                        existing.version += 1
                        existing.updated_at = now
                    resp_payload = {"version": existing.version}
        else:
            status_str = "rejected"

        db.add(
            SyncOperation(
                user_id=user_id,
                idempotency_key=op.idempotency_key,
                entity_type=op.entity_type,
                entity_id=op.entity_id,
                operation=op.operation,
                status=status_str,
                response_payload=resp_payload,
            )
        )
        results.append(
            {
                "idempotency_key": op.idempotency_key,
                "entity_type": op.entity_type,
                "entity_id": str(op.entity_id),
                "status": status_str,
                **resp_payload,
            }
        )

    db.commit()
    return {
        "results": results,
        "conflicts": conflicts,
        "server_time": now.isoformat(),
    }


def pull_changes(db: Session, user_id: uuid.UUID, since: datetime | None = None) -> dict[str, Any]:
    s_stmt = (
        select(WorkoutSession)
        .options(joinedload(WorkoutSession.exercises).joinedload(WorkoutExercise.sets))
        .where(WorkoutSession.user_id == user_id)
    )
    if since:
        s_stmt = s_stmt.where(WorkoutSession.updated_at > since)
    sessions = db.scalars(s_stmt).unique().all()

    bw_stmt = select(BodyweightLog).where(BodyweightLog.user_id == user_id)
    if since:
        bw_stmt = bw_stmt.where(BodyweightLog.updated_at > since)
    bw_logs = db.scalars(bw_stmt).all()

    open_conflicts = db.scalars(
        select(SyncConflict).where(SyncConflict.user_id == user_id, SyncConflict.resolution.is_(None))
    ).all()

    return {
        "server_time": datetime.now(timezone.utc).isoformat(),
        "workout_sessions": [_serialize_session(s) for s in sessions],
        "bodyweight_logs": [
            {
                "id": str(b.id),
                "log_date": b.log_date.isoformat(),
                "weight_kg": float(b.weight_kg),
                "notes": b.notes,
                "version": b.version,
                "deleted_at": b.deleted_at.isoformat() if b.deleted_at else None,
            }
            for b in bw_logs
        ],
        "conflicts": [
            {
                "id": str(c.id),
                "entity_type": c.entity_type,
                "entity_id": str(c.entity_id),
                "client_version": c.client_version,
                "server_version": c.server_version,
                "client_payload": c.client_payload,
                "server_payload": c.server_payload,
                "created_at": c.created_at.isoformat(),
            }
            for c in open_conflicts
        ],
    }
