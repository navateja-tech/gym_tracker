from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import analytics, auth, exercises, routines, sync, system, workouts
from app.core.config import get_settings
from app.database.seed import seed_reference_data
from app.database.session import SessionLocal


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Safe idempotent reference seed (never drops or overwrites existing user data)
    try:
        with SessionLocal() as db:
            seed_reference_data(db)
    except Exception:
        # Allow app to start so /health remains available even if DB is temporarily unreachable
        pass
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Personal Gym Tracker API",
        version="2.0.0",
        description="Offline-first personal workout tracking API with PostgreSQL persistence and sync.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(system.router)
    app.include_router(auth.router)
    app.include_router(exercises.router)
    app.include_router(routines.router)
    app.include_router(workouts.router)
    app.include_router(analytics.router)
    app.include_router(sync.router)

    return app


app = create_app()
