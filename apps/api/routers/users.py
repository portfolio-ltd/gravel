from fastapi import APIRouter, HTTPException

from dependencies import DB, CurrentUser
from schemas.sdlc import PreferencesOut
from schemas.user import ApiKeysIn, ApiKeysMasked, PreferencesIn, UserOut, UserUpdate
from services import agent, backup, local_runner
from services.users import get_masked_keys, save_api_keys

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserOut)
async def me(current_user: CurrentUser):
    return current_user


@router.patch("/me", response_model=UserOut)
async def update_me(body: UserUpdate, current_user: CurrentUser, db: DB):
    if body.name is not None and body.name.strip():
        current_user.name = body.name.strip()[:120]
    db.add(current_user)
    await db.flush()
    return current_user


@router.get("/me/preferences", response_model=PreferencesOut)
async def get_preferences(current_user: CurrentUser):
    return PreferencesOut(preferences=current_user.preferences or {})


@router.put("/me/preferences", response_model=PreferencesOut)
async def put_preferences(body: PreferencesIn, current_user: CurrentUser, db: DB):
    import json
    if len(json.dumps(body.preferences)) > 32_000:
        raise HTTPException(status_code=413, detail="Preferences are too large")
    chosen = str(body.preferences.get("backupDir") or "").strip()
    if chosen:
        try:
            backup.resolve_dir(chosen)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    current_user.preferences = body.preferences
    db.add(current_user)
    # Committed before the runner is stopped or started: a stopping runner reports
    # back over HTTP, and that request must not wait on this one for the database
    await db.commit()
    await local_runner.sync(body.preferences)  # the engine choice lives in preferences
    agent.schedule_waiting(current_user.id)  # runs queued for the previous engine
    return PreferencesOut(preferences=current_user.preferences)


@router.get("/me/engine")
async def engine(current_user: CurrentUser):
    """Who does the AI work: the chosen engine, the built-in runner's state, and which AI CLIs are installed."""
    return {"engine": local_runner.engine_of(current_user.preferences), **local_runner.status()}


@router.put("/me/api-keys", status_code=204)
async def save_keys(body: ApiKeysIn, current_user: CurrentUser, db: DB):
    save_api_keys(current_user, body)
    db.add(current_user)
    await db.commit()
    agent.schedule_waiting(current_user.id)  # runs that were waiting for a key


@router.get("/me/api-keys", response_model=ApiKeysMasked)
async def get_keys(current_user: CurrentUser):
    return get_masked_keys(current_user)
