from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.database.session import get_db
from app.models.sync import SyncConflict
from app.models.user import User
from app.schemas.domain import SyncConflictResolveRequest, SyncPushRequest
from app.services.sync_service import _apply_session_payload, process_sync_operations, pull_changes

router = APIRouter(prefix="/api/v1/sync", tags=["Synchronization"])


@router.post("/push")
def sync_push(
    payload: SyncPushRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return process_sync_operations(db, current_user.id, payload.operations)


@router.get("/pull")
def sync_pull(
    since: datetime | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return pull_changes(db, current_user.id, since)


@router.get("/conflicts")
def list_conflicts(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    rows = db.scalars(
        select(SyncConflict).where(SyncConflict.user_id == current_user.id, SyncConflict.resolution.is_(None))
    ).all()
    return [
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
        for c in rows
    ]


@router.post("/conflicts/{conflict_id}/resolve")
def resolve_conflict(
    conflict_id: uuid.UUID,
    payload: SyncConflictResolveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    conflict = db.get(SyncConflict, conflict_id)
    if not conflict or conflict.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conflict not found.")

    if payload.resolution == "keep_local" and conflict.entity_type == "workout_session":
        _apply_session_payload(db, current_user.id, conflict.entity_id, conflict.client_payload)

    conflict.resolution = payload.resolution
    conflict.resolved_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": str(conflict.id), "resolution": conflict.resolution}
