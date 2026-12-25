from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models.workout import BodyweightLog, WorkoutExercise, WorkoutSession, WorkoutSet


def estimate_epley_1rm(weight_kg: float, reps: int) -> float | None:
    """Epley estimated 1RM formula for eligible weighted sets (1–15 reps)."""
    if weight_kg <= 0 or reps <= 0 or reps > 15:
        return None
    if reps == 1:
        return round(weight_kg, 2)
    return round(weight_kg * (1 + reps / 30.0), 2)


def effective_load_kg(weight_kg: float | None, convention: str) -> float:
    if weight_kg is None:
        return 0.0
    val = float(weight_kg)
    # Per-hand dumbbells represent one hand's weight; total external load is 2x.
    if convention == "per_hand":
        return val * 2.0
    return val


def is_eligible_working_set(s: WorkoutSet) -> bool:
    return bool(s.is_completed and s.deleted_at is None and s.set_type != "warmup")


def compute_overall_analytics(
    db: Session,
    user_id: uuid.UUID,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict[str, Any]:
    stmt = (
        select(WorkoutSession)
        .options(joinedload(WorkoutSession.exercises).joinedload(WorkoutExercise.sets))
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == "completed",
            WorkoutSession.deleted_at.is_(None),
        )
        .order_by(WorkoutSession.workout_date.desc())
    )
    if start_date:
        stmt = stmt.where(WorkoutSession.workout_date >= start_date)
    if end_date:
        stmt = stmt.where(WorkoutSession.workout_date <= end_date)

    sessions = db.scalars(stmt).unique().all()

    today = datetime.now(timezone.utc).date()
    week_start = today - timedelta(days=today.weekday())
    month_start = today.replace(day=1)

    total_workouts = len(sessions)
    weekly_workouts = sum(1 for s in sessions if s.workout_date >= week_start)
    monthly_workouts = sum(1 for s in sessions if s.workout_date >= month_start)

    total_working_sets = 0
    total_reps = 0
    total_volume_kg = 0.0
    durations = []
    muscle_volume: dict[str, int] = defaultdict(int)
    pr_count = 0
    workout_dates: set[str] = set()
    recent_prs: list[dict[str, Any]] = []

    for session in sessions:
        workout_dates.add(session.workout_date.isoformat())
        if session.duration_seconds:
            durations.append(session.duration_seconds)
        for we in session.exercises:
            if we.deleted_at is not None or we.is_warmup:
                continue
            for st in we.sets:
                if not is_eligible_working_set(st):
                    continue
                total_working_sets += 1
                muscle_volume[we.primary_muscle_snapshot or "other"] += 1
                if st.reps:
                    total_reps += st.reps
                if st.weight_kg is not None and st.reps:
                    total_volume_kg += effective_load_kg(float(st.weight_kg), we.weight_convention_snapshot) * st.reps
                if st.is_pr:
                    pr_count += 1
                    recent_prs.append(
                        {
                            "exercise_id": str(we.exercise_id),
                            "exercise_name": we.exercise_name_snapshot,
                            "weight_kg": float(st.weight_kg) if st.weight_kg is not None else None,
                            "reps": st.reps,
                            "workout_date": session.workout_date.isoformat(),
                            "session_id": str(session.id),
                        }
                    )

    avg_duration_seconds = int(sum(durations) / len(durations)) if durations else 0

    bodyweight_logs = db.scalars(
        select(BodyweightLog)
        .where(BodyweightLog.user_id == user_id, BodyweightLog.deleted_at.is_(None))
        .order_by(BodyweightLog.log_date.asc())
    ).all()

    return {
        "total_workouts": total_workouts,
        "weekly_workouts": weekly_workouts,
        "monthly_workouts": monthly_workouts,
        "total_working_sets": total_working_sets,
        "total_reps": total_reps,
        "total_volume_kg": round(total_volume_kg, 2),
        "avg_duration_seconds": avg_duration_seconds,
        "pr_count": pr_count,
        "recent_prs": recent_prs[:10],
        "muscle_distribution": [
            {"muscle": k, "working_sets": v}
            for k, v in sorted(muscle_volume.items(), key=lambda x: x[1], reverse=True)
        ],
        "workout_dates": sorted(workout_dates),
        "bodyweight_logs": [
            {"id": str(b.id), "log_date": b.log_date.isoformat(), "weight_kg": float(b.weight_kg), "notes": b.notes}
            for b in bodyweight_logs
        ],
    }


def compute_exercise_progress(
    db: Session,
    user_id: uuid.UUID,
    exercise_id: uuid.UUID,
    start_date: date | None = None,
    end_date: date | None = None,
) -> dict[str, Any]:
    stmt = (
        select(WorkoutSession)
        .options(joinedload(WorkoutSession.exercises).joinedload(WorkoutExercise.sets))
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == "completed",
            WorkoutSession.deleted_at.is_(None),
        )
        .order_by(WorkoutSession.workout_date.asc(), WorkoutSession.started_at.asc())
    )
    if start_date:
        stmt = stmt.where(WorkoutSession.workout_date >= start_date)
    if end_date:
        stmt = stmt.where(WorkoutSession.workout_date <= end_date)

    sessions = db.scalars(stmt).unique().all()
    points: list[dict[str, Any]] = []
    tracking_type = "weight_reps"
    exercise_name = ""
    personal_best: dict[str, Any] | None = None

    for session in sessions:
        for we in session.exercises:
            if we.deleted_at is not None or we.exercise_id != exercise_id:
                continue
            tracking_type = we.tracking_type_snapshot
            exercise_name = we.exercise_name_snapshot
            working_sets = [s for s in we.sets if is_eligible_working_set(s)]
            if not working_sets:
                continue

            max_weight = max((float(s.weight_kg) for s in working_sets if s.weight_kg is not None), default=None)
            min_assist = min((float(s.weight_kg) for s in working_sets if s.weight_kg is not None), default=None)
            best_reps = max((s.reps for s in working_sets if s.reps is not None), default=None)
            total_volume = sum(
                effective_load_kg(float(s.weight_kg), we.weight_convention_snapshot) * (s.reps or 0)
                for s in working_sets
                if s.weight_kg is not None and s.reps is not None
            )
            total_duration = sum((s.duration_seconds or 0) for s in working_sets)
            total_distance = sum((float(s.distance_meters) for s in working_sets if s.distance_meters is not None), 0.0)
            best_e1rm = max(
                (
                    estimate_epley_1rm(float(s.weight_kg), s.reps)
                    for s in working_sets
                    if s.weight_kg is not None and s.reps is not None
                    and estimate_epley_1rm(float(s.weight_kg), s.reps) is not None
                ),
                default=None,
            )

            point = {
                "session_id": str(session.id),
                "workout_date": session.workout_date.isoformat(),
                "workout_name": session.name,
                "max_weight_kg": max_weight,
                "min_assistance_kg": min_assist if tracking_type == "assisted_reps" else None,
                "best_reps": best_reps,
                "working_sets": len(working_sets),
                "volume_kg": round(total_volume, 2),
                "estimated_1rm_kg": best_e1rm,
                "total_duration_seconds": total_duration or None,
                "total_distance_meters": round(total_distance, 2) if total_distance else None,
                "pace_sec_per_km": round(total_duration / (total_distance / 1000.0), 1)
                if total_duration and total_distance > 0
                else None,
            }
            points.append(point)

            if personal_best is None:
                personal_best = dict(point)
            elif tracking_type == "assisted_reps":
                if min_assist is not None and (
                    personal_best.get("min_assistance_kg") is None
                    or min_assist < personal_best["min_assistance_kg"]
                ):
                    personal_best = dict(point)
            elif (max_weight or 0) > (personal_best.get("max_weight_kg") or 0):
                personal_best = dict(point)
            elif max_weight == personal_best.get("max_weight_kg") and (best_reps or 0) > (
                personal_best.get("best_reps") or 0
            ):
                personal_best = dict(point)

    # Rule-based progressive overload suggestion
    suggestion = None
    if len(points) >= 2:
        latest = points[-1]
        prev = points[-2]
        if tracking_type == "assisted_reps":
            if (latest["min_assistance_kg"] or 999) < (prev["min_assistance_kg"] or 999):
                suggestion = "Assistance weight decreased compared to your previous session."
        elif (latest["max_weight_kg"] or 0) > (prev["max_weight_kg"] or 0):
            suggestion = "New top weight reached compared to the previous session."
        elif latest["max_weight_kg"] == prev["max_weight_kg"] and (latest["best_reps"] or 0) > (prev["best_reps"] or 0):
            suggestion = "Repetition progression achieved at the same load."
        elif len(points) >= 3 and points[-1]["volume_kg"] <= points[-2]["volume_kg"] <= points[-3]["volume_kg"]:
            suggestion = "Performance plateau across the last 3 comparable sessions. Consider adjusting volume, rest, or load."

    return {
        "exercise_id": str(exercise_id),
        "exercise_name": exercise_name,
        "tracking_type": tracking_type,
        "points": points,
        "personal_best": personal_best,
        "progression_note": suggestion,
    }
