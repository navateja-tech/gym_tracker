from __future__ import annotations

import os
import tempfile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

# Configure isolated SQLite test DB before importing app
_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp.name}"
os.environ["ENVIRONMENT"] = "test"
os.environ["ALLOW_REGISTRATION"] = "true"
os.environ["EMAIL_PROVIDER"] = "none"

from app.database.seed import seed_reference_data  # noqa: E402
from app.database.session import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402

engine = create_engine(f"sqlite:///{_tmp.name}", connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    Base.metadata.create_all(bind=engine)
    with TestingSessionLocal() as db:
        seed_reference_data(db)
    yield
    Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def client():
    return TestClient(app)


def test_health_and_ready(client: TestClient):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    r2 = client.get("/ready")
    assert r2.status_code == 200
    assert r2.json()["database"] == "ok"


def test_full_auth_routine_workout_sync_flow(client: TestClient):
    # Register
    reg = client.post(
        "/api/v1/auth/register",
        json={"email": "owner@example.com", "password": "StrongPassword123!", "full_name": "Alex"},
    )
    assert reg.status_code == 201
    assert reg.json()["user"]["email"] == "owner@example.com"

    # Exercise library seeded
    exs = client.get("/api/v1/exercises")
    assert exs.status_code == 200
    assert len(exs.json()) >= 400

    # Load predefined 6-day routine twice -> must stay idempotent
    r1 = client.post("/api/v1/routines/load-predefined")
    assert r1.status_code == 200
    r2 = client.post("/api/v1/routines/load-predefined")
    assert r2.status_code == 200
    assert r1.json()["id"] == r2.json()["id"]
    assert len(r1.json()["days"]) == 7

    # Start workout from Monday
    mon = next(d for d in r1.json()["days"] if d["weekday"] == 0)
    first_ex = mon["exercises"][3]  # Incline Barbell Bench Press
    w = client.post(
        "/api/v1/workouts",
        json={
            "routine_id": r1.json()["id"],
            "routine_day_id": mon["id"],
            "name": mon["name"],
            "exercises": [
                {
                    "exercise_id": first_ex["exercise_id"],
                    "exercise_name_snapshot": first_ex["exercise_name"],
                    "primary_muscle_snapshot": first_ex["primary_muscle_id"] or "upper_chest",
                    "tracking_type_snapshot": "weight_reps",
                    "weight_convention_snapshot": "total",
                    "target_sets": 3,
                    "target_min_reps": 8,
                    "target_max_reps": 12,
                    "sets": [
                        {"set_number": 1, "set_type": "working", "weight_kg": 60, "reps": 10, "is_completed": True}
                    ],
                }
            ],
        },
    )
    assert w.status_code == 201
    session_id = w.json()["id"]

    # Finish workout
    fin = client.patch(f"/api/v1/workouts/{session_id}", json={"status": "completed", "duration_seconds": 2700})
    assert fin.status_code == 200
    assert fin.json()["status"] == "completed"

    # Delete routine -> historical workout snapshot must remain intact
    client.delete(f"/api/v1/routines/{r1.json()['id']}")
    history = client.get("/api/v1/workouts?status=completed")
    assert history.status_code == 200
    assert any(s["id"] == session_id for s in history.json())

    # Analytics reflects workout
    overview = client.get("/api/v1/analytics/overview")
    assert overview.status_code == 200
    assert overview.json()["total_workouts"] >= 1
    assert overview.json()["total_volume_kg"] >= 600

    # Sync conflict detection (stale base_version)
    push = client.post(
        "/api/v1/sync/push",
        json={
            "operations": [
                {
                    "idempotency_key": "stale-edit-001",
                    "entity_type": "workout_session",
                    "entity_id": session_id,
                    "operation": "upsert",
                    "base_version": 1,
                    "payload": {"name": "Conflicting Edit", "status": "completed"},
                }
            ]
        },
    )
    assert push.status_code == 200
    assert push.json()["results"][0]["status"] == "conflict"

    # Forgot password without email provider must return 503 (never fake success)
    fp = client.post("/api/v1/auth/forgot-password", json={"email": "owner@example.com"})
    assert fp.status_code == 503
