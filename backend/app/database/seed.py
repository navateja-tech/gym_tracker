from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.seed_data import (
    EQUIPMENT_LIST,
    EXERCISE_CATALOG,
    MUSCLE_GROUPS,
    PREDEFINED_ROUTINE_KEY,
    PREDEFINED_SPLIT_DAYS,
    det_uuid,
)
from app.models.exercise import (
    Equipment,
    Exercise,
    ExerciseAlternative,
    ExerciseMuscle,
    MuscleGroup,
)
from app.models.routine import Routine, RoutineDay, RoutineExercise
from app.models.user import UserPreferences


def seed_reference_data(db: Session) -> None:
    """Idempotent seeding of muscle groups, equipment, and the built-in 400+ exercise library."""
    existing_muscles = {m.id for m in db.scalars(select(MuscleGroup)).all()}
    for m_id, m_name, m_cat in MUSCLE_GROUPS:
        if m_id not in existing_muscles:
            db.add(MuscleGroup(id=m_id, name=m_name, category=m_cat))

    existing_equip = {e.id for e in db.scalars(select(Equipment)).all()}
    for e_id, e_name in EQUIPMENT_LIST:
        if e_id not in existing_equip:
            db.add(Equipment(id=e_id, name=e_name))

    db.flush()

    existing_slugs = {s for s in db.scalars(select(Exercise.slug)).all() if s}
    slug_to_id: dict[str, uuid.UUID] = {}

    for item in EXERCISE_CATALOG:
        slug_to_id[item["slug"]] = item["id"]
        if item["slug"] in existing_slugs:
            continue
        exercise = Exercise(
            id=item["id"],
            slug=item["slug"],
            owner_user_id=None,
            name=item["name"],
            aliases=item["aliases"],
            primary_muscle_id=item["primary_muscle_id"],
            equipment_id=item["equipment_id"],
            tracking_type=item["tracking_type"],
            weight_convention=item["weight_convention"],
            description=item["description"],
            instructions=item.get("instructions", ""),
            is_custom=False,
            is_archived=False,
        )
        db.add(exercise)
        for sec in item["secondary_muscle_ids"]:
            db.add(ExerciseMuscle(exercise_id=item["id"], muscle_group_id=sec, role="secondary"))

    db.flush()

    existing_alts = {
        (a.exercise_id, a.alternative_exercise_id)
        for a in db.scalars(select(ExerciseAlternative)).all()
    }
    for item in EXERCISE_CATALOG:
        src_id = item["id"]
        for alt_slug in item.get("alternative_slugs", []):
            alt_id = slug_to_id.get(alt_slug)
            if alt_id and (src_id, alt_id) not in existing_alts:
                db.add(ExerciseAlternative(exercise_id=src_id, alternative_exercise_id=alt_id))
                existing_alts.add((src_id, alt_id))

    db.commit()


def load_predefined_routine_for_user(db: Session, user_id: uuid.UUID) -> Routine:
    """Import 'My 6-Day Gym Split' once per user without duplicating or overwriting user edits."""
    existing = db.scalar(
        select(Routine).where(
            Routine.user_id == user_id,
            Routine.source_template_key == PREDEFINED_ROUTINE_KEY,
        )
    )
    if existing:
        return existing

    # Ensure exercise catalog exists
    all_exercises = db.scalars(select(Exercise).where(Exercise.owner_user_id.is_(None))).all()
    if not all_exercises:
        seed_reference_data(db)
        all_exercises = db.scalars(select(Exercise).where(Exercise.owner_user_id.is_(None))).all()

    name_to_id = {ex.name.lower(): ex.id for ex in all_exercises}

    prefs = db.get(UserPreferences, user_id)
    default_sets = prefs.default_target_sets if prefs else 3
    default_min = prefs.default_min_reps if prefs else 8
    default_max = prefs.default_max_reps if prefs else 12
    default_rest = prefs.default_rest_seconds if prefs else 90
    default_inc = float(prefs.default_weight_increment_kg) if prefs else 2.5

    # Deactivate existing active routines for a clean switch
    active_routines = db.scalars(
        select(Routine).where(Routine.user_id == user_id, Routine.is_active.is_(True))
    ).all()
    for r in active_routines:
        r.is_active = False

    routine = Routine(
        user_id=user_id,
        name="My 6-Day Gym Split",
        description="Monday–Sunday 6-day push/legs/pull hypertrophy split with Thursday rest.",
        is_active=True,
        is_archived=False,
        is_template=False,
        source_template_key=PREDEFINED_ROUTINE_KEY,
    )
    db.add(routine)
    db.flush()

    day_ids_by_weekday: dict[int, uuid.UUID] = {}
    for weekday, day_name, is_rest, items, _paired in PREDEFINED_SPLIT_DAYS:
        day_id = uuid.uuid4()
        day_ids_by_weekday[weekday] = day_id
        day = RoutineDay(
            id=day_id,
            routine_id=routine.id,
            weekday=weekday,
            name=day_name,
            is_rest_day=is_rest,
        )
        db.add(day)
        db.flush()

        for idx, (ex_name, section_label, is_warmup, notes, alt_names) in enumerate(items):
            ex_id = name_to_id.get(ex_name.lower())
            if not ex_id:
                ex_id = det_uuid(f"exercise:{ex_name.lower().replace(' ', '-')}")
            alt_ids = [str(name_to_id[a.lower()]) for a in alt_names if a.lower() in name_to_id]
            db.add(
                RoutineExercise(
                    routine_day_id=day.id,
                    exercise_id=ex_id,
                    order_index=idx,
                    section_label=section_label,
                    is_warmup=is_warmup,
                    target_sets=1 if is_warmup else default_sets,
                    target_min_reps=default_min,
                    target_max_reps=default_max,
                    rest_seconds=60 if is_warmup else default_rest,
                    weight_increment_kg=default_inc,
                    notes=notes,
                    alternative_exercise_ids=alt_ids,
                )
            )

    # Link paired days (Mon<->Fri, Tue<->Sat, Wed<->Sun) for optional "apply to both"
    for weekday, _name, _is_rest, _items, paired in PREDEFINED_SPLIT_DAYS:
        if paired is not None:
            day = db.get(RoutineDay, day_ids_by_weekday[weekday])
            if day:
                day.linked_day_id = day_ids_by_weekday[paired]

    if prefs:
        prefs.predefined_routine_loaded = True
        prefs.onboarding_completed = True

    db.commit()
    db.refresh(routine)
    return routine
