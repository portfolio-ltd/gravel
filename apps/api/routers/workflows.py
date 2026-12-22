from fastapi import APIRouter, HTTPException

import services.workflows as wf_service
from dependencies import DB, CurrentOrg, CurrentUser
from schemas.workflow import (
    StageReorderRequest,
    WorkflowCreate,
    WorkflowFromTemplate,
    WorkflowLoopCreate,
    WorkflowLoopOut,
    WorkflowLoopUpdate,
    WorkflowOut,
    WorkflowStageCreate,
    WorkflowStageOut,
    WorkflowStageUpdate,
    WorkflowUpdate,
)

router = APIRouter(prefix="/workflows", tags=["workflows"])


@router.get("", response_model=list[WorkflowOut])
async def list_workflows(current_user: CurrentUser, org: CurrentOrg, db: DB):
    return await wf_service.list_workflows(db, org.id)


@router.post("", response_model=WorkflowOut, status_code=201)
async def create_workflow(body: WorkflowCreate, current_user: CurrentUser, org: CurrentOrg, db: DB):
    return await wf_service.create_workflow(db, current_user.id, body, organization_id=org.id)


@router.get("/templates")
async def list_templates(current_user: CurrentUser):
    from services.sdlc import WORKFLOW_TEMPLATES
    return [{"key": k, "name": t["name"], "description": t["description"], "recommended": t["recommended"],
             "stages": t["stages"], "loops": t.get("loops", [])} for k, t in WORKFLOW_TEMPLATES.items()]


@router.post("/from-template", response_model=WorkflowOut, status_code=201)
async def create_from_template(body: WorkflowFromTemplate, current_user: CurrentUser, org: CurrentOrg, db: DB):
    from services.sdlc import instantiate_template
    return await instantiate_template(db, body.template_key, current_user.id, org.id, name=body.name)


@router.get("/{workflow_id}", response_model=WorkflowOut)
async def get_workflow(workflow_id: str, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    return wf


@router.patch("/{workflow_id}", response_model=WorkflowOut)
async def update_workflow(workflow_id: str, body: WorkflowUpdate, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    return await wf_service.update_workflow(db, wf, body)


@router.delete("/{workflow_id}", status_code=204)
async def delete_workflow(workflow_id: str, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    await wf_service.delete_workflow(db, wf)


@router.post("/{workflow_id}/stages", response_model=WorkflowStageOut, status_code=201)
async def add_stage(workflow_id: str, body: WorkflowStageCreate, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    return await wf_service.add_stage(db, wf, body)


# NOTE: the literal 'reorder' route must precede '/{stage_id}' — FastAPI matches
# in declaration order, otherwise "reorder" is parsed as a stage_id and 422s
# (a real bug once: the editor's reorder call failed with a 422).
@router.patch("/{workflow_id}/stages/reorder", response_model=WorkflowOut)
async def reorder_stages(workflow_id: str, body: StageReorderRequest, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    return await wf_service.reorder_stages(db, wf, body.stages)


@router.patch("/{workflow_id}/stages/{stage_id}", response_model=WorkflowStageOut)
async def update_stage(workflow_id: str, stage_id: str, body: WorkflowStageUpdate, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    stage = next((s for s in wf.stages if s.id == stage_id), None)
    if not stage:
        raise HTTPException(404, "Stage not found in this workflow")
    return await wf_service.update_stage(db, wf, stage, body)


@router.delete("/{workflow_id}/stages/{stage_id}", status_code=204)
async def delete_stage(workflow_id: str, stage_id: str, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    stage = next((s for s in wf.stages if s.id == stage_id), None)
    if not stage:
        raise HTTPException(404, "Stage not found in this workflow")
    await wf_service.delete_stage(db, stage)


@router.post("/{workflow_id}/loops", response_model=WorkflowLoopOut, status_code=201)
async def add_loop(workflow_id: str, body: WorkflowLoopCreate, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    return await wf_service.add_loop(db, wf, body)


@router.patch("/{workflow_id}/loops/{loop_id}", response_model=WorkflowLoopOut)
async def update_loop(workflow_id: str, loop_id: str, body: WorkflowLoopUpdate,
                      current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    loop = next((x for x in wf.loops if x.id == loop_id), None)
    if not loop:
        raise HTTPException(404, "Loop not found in this workflow")
    return await wf_service.update_loop(db, wf, loop, body)


@router.delete("/{workflow_id}/loops/{loop_id}", status_code=204)
async def delete_loop(workflow_id: str, loop_id: str, current_user: CurrentUser, org: CurrentOrg, db: DB):
    wf = await wf_service.get_workflow(db, workflow_id, org.id)
    if not wf:
        raise HTTPException(404, "Workflow not found")
    loop = next((x for x in wf.loops if x.id == loop_id), None)
    if not loop:
        raise HTTPException(404, "Loop not found in this workflow")
    await wf_service.delete_loop(db, loop)
