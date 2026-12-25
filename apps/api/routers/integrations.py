
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import select

from config import settings
from dependencies import DB, CurrentOrg, CurrentUser
from models.integration import GitIntegration
from schemas.integration import (
    GitIntegrationCreate,
    GitIntegrationOut,
    GitIntegrationUpdate,
)
from services import github as github_svc

router = APIRouter(prefix="/integrations", tags=["integrations"])


def _encrypt(value: str) -> str:
    return settings.fernet.encrypt(value.encode()).decode()


def _decrypt(value: str) -> str:
    return settings.fernet.decrypt(value.encode()).decode()


def _git_out(row: GitIntegration) -> GitIntegrationOut:
    return GitIntegrationOut(
        id=row.id,
        owner_id=row.owner_id,
        provider=row.provider,
        name=row.name,
        base_url=row.base_url,
        default_branch=row.default_branch,
        is_active=row.is_active,
        has_token=bool(row.access_token_encrypted),
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


# ── Git integrations ──────────────────────────────────────────────────────────

@router.get("/git", response_model=list[GitIntegrationOut])
async def list_git(user: CurrentUser, org: CurrentOrg, db: DB):
    rows = await db.scalars(select(GitIntegration).where(GitIntegration.organization_id == org.id))
    return [_git_out(r) for r in rows.all()]


@router.post("/git", response_model=GitIntegrationOut, status_code=201)
async def create_git(body: GitIntegrationCreate, user: CurrentUser, org: CurrentOrg, db: DB):
    row = GitIntegration(
        owner_id=user.id,
        organization_id=org.id,
        provider=body.provider,
        name=body.name,
        base_url=body.base_url,
        default_branch=body.default_branch,
        access_token_encrypted=_encrypt(body.access_token) if body.access_token else None,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _git_out(row)


@router.patch("/git/{integration_id}", response_model=GitIntegrationOut)
async def update_git(integration_id: str, body: GitIntegrationUpdate, user: CurrentUser, org: CurrentOrg, db: DB):
    row = await db.get(GitIntegration, integration_id)
    if not row or row.organization_id != org.id:
        raise HTTPException(404, "Integration not found")
    if body.name is not None:           row.name = body.name
    if body.base_url is not None:       row.base_url = body.base_url
    if body.default_branch is not None: row.default_branch = body.default_branch
    if body.is_active is not None:      row.is_active = body.is_active
    if body.access_token is not None:
        row.access_token_encrypted = _encrypt(body.access_token) if body.access_token else None
    await db.commit()
    await db.refresh(row)
    return _git_out(row)


@router.delete("/git/{integration_id}", status_code=204)
async def delete_git(integration_id: str, user: CurrentUser, org: CurrentOrg, db: DB):
    row = await db.get(GitIntegration, integration_id)
    if not row or row.organization_id != org.id:
        raise HTTPException(404, "Integration not found")
    await db.delete(row)
    await db.commit()


# ── GitHub helpers ──────────────────────────────────────────────────────────────

class BranchRequest(BaseModel):
    repo_url: str
    branch_name: str
    base_branch: str = "main"


class PRRequest(BaseModel):
    repo_url: str
    title: str
    body: str
    head: str
    base: str = "main"


@router.get("/git/{integration_id}/verify")
async def verify_github(integration_id: str, user: CurrentUser, org: CurrentOrg, db: DB, repo_url: str | None = None):
    row = await db.get(GitIntegration, integration_id)
    if not row or row.organization_id != org.id:
        raise HTTPException(404, "Integration not found")
    if not row.access_token_encrypted:
        raise HTTPException(400, "No token configured")
    token = _decrypt(row.access_token_encrypted)
    target = repo_url or row.base_url
    if not target:
        raise HTTPException(400, "No repo URL configured — pass ?repo_url=https://github.com/owner/repo")
    try:
        return await github_svc.verify_access(target, token)
    except ValueError as exc:  # not a GitHub repository address
        raise HTTPException(400, str(exc))


@router.post("/git/{integration_id}/branch")
async def create_branch(integration_id: str, body: BranchRequest, user: CurrentUser, org: CurrentOrg, db: DB):
    row = await db.get(GitIntegration, integration_id)
    if not row or row.organization_id != org.id:
        raise HTTPException(404, "Integration not found")
    token = _decrypt(row.access_token_encrypted)
    return await github_svc.create_branch(body.repo_url, token, body.branch_name, body.base_branch)


@router.post("/git/{integration_id}/pr")
async def create_pr(integration_id: str, body: PRRequest, user: CurrentUser, org: CurrentOrg, db: DB):
    row = await db.get(GitIntegration, integration_id)
    if not row or row.organization_id != org.id:
        raise HTTPException(404, "Integration not found")
    token = _decrypt(row.access_token_encrypted)
    return await github_svc.create_pull_request(body.repo_url, token, body.title, body.body, body.head, body.base)
