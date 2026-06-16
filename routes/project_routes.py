"""Project Cockpit routes."""

from __future__ import annotations

import os
from typing import Any, Dict

from fastapi import APIRouter, Body, HTTPException, Query, Request

from src.auth_helpers import require_user
from src.project_registry import (
    analyze_project,
    bootstrap_brain,
    create_handoff,
    create_review,
    detect_project,
    ensure_demo_project,
    get_brain_file,
    get_execution_run,
    get_project,
    get_registry_snapshot,
    list_brain_files,
    list_execution_runs,
    move_queue_task,
    review_project,
    summarize_queue,
    run_next_project,
    update_brain_file,
    update_project_brain_summary,
)
from src.request_models import ProjectCreateRequest, ProjectFileRequest

router = APIRouter(prefix="/api", tags=["projects"])

AGENT_PROFILES = [
    {
        "id": "architect",
        "label": "Architect",
        "role": "architect",
        "default_model": "hermes3:8b",
        "provider": "local",
        "system_prompt": "Understand the project, maintain the Brain, organize the queue, and prepare handoffs. Do not implement code by default.",
        "permissions": {
            "brain_read": True,
            "brain_write": True,
            "workspace_write": False,
            "shell": True,
            "mcp": False,
        },
        "feature_flags": {
            "can_write_brain": True,
            "can_plan": True,
            "can_code": False,
        },
        "available": True,
    },
    {
        "id": "developer_hobby",
        "label": "Developer Hobby",
        "role": "developer",
        "default_model": "qwen2.5-coder:14b",
        "provider": "local",
        "system_prompt": "Implement one small task at a time inside the project workspace and report validation with evidence.",
        "permissions": {
            "brain_read": True,
            "brain_write": False,
            "workspace_write": True,
            "shell": True,
            "mcp": False,
        },
        "feature_flags": {
            "can_write_brain": False,
            "can_code": True,
            "one_task_only": True,
        },
        "available": True,
    },
    {
        "id": "developer_professional",
        "label": "Developer Professional",
        "role": "developer",
        "default_model": "codex",
        "provider": "openai",
        "system_prompt": "Use the configured OpenAI/Codex provider to execute an important project task with evidence and validation.",
        "permissions": {
            "brain_read": True,
            "brain_write": False,
            "workspace_write": True,
            "shell": True,
            "mcp": False,
        },
        "feature_flags": {
            "can_write_brain": False,
            "can_code": True,
            "requires_api_key": True,
        },
        "available": bool(os.getenv("OPENAI_API_KEY")),
    },
    {
        "id": "reviewer",
        "label": "Reviewer",
        "role": "reviewer",
        "default_model": "hermes3:8b",
        "provider": "local",
        "system_prompt": "Review the diff, validation evidence, and changelog. Write a recommendation only.",
        "permissions": {
            "brain_read": True,
            "brain_write": True,
            "workspace_write": False,
            "shell": True,
            "mcp": False,
        },
        "feature_flags": {
            "can_write_brain": True,
            "can_review": True,
            "can_code": False,
        },
        "available": True,
    },
    {
        "id": "godot_specialist_disabled",
        "label": "Godot Specialist",
        "role": "specialist",
        "default_model": "hermes3:8b",
        "provider": "local",
        "system_prompt": "Experimental Godot specialist, disabled by default.",
        "permissions": {
            "brain_read": True,
            "brain_write": False,
            "workspace_write": False,
            "shell": False,
            "mcp": False,
        },
        "feature_flags": {
            "experimental": True,
            "enabled": False,
        },
        "available": False,
    },
]


def _require_project(request: Request, project_id: str) -> Dict[str, Any]:
    require_user(request)
    project = get_project(project_id)
    if not project:
        raise HTTPException(404, f"Project {project_id} not found")
    return project


def _profile_for_mode(mode: str, *, action: str) -> Dict[str, Any]:
    mode = (mode or "hobby").lower()
    if action == "analyze":
        profile_id = "architect"
    elif action == "review":
        profile_id = "reviewer"
    elif mode == "professional":
        profile_id = "developer_professional"
    else:
        profile_id = "developer_hobby"
    profile = next((item for item in AGENT_PROFILES if item["id"] == profile_id), None)
    if not profile:
        raise HTTPException(400, f"Profile {profile_id} is not available")
    if profile_id == "developer_professional" and not profile.get("available", False):
        raise HTTPException(400, "Professional mode requires OPENAI_API_KEY / Codex configuration.")
    return profile


def setup_project_routes():
    @router.get("/agent-profiles")
    def list_agent_profiles(request: Request):
        require_user(request)
        return AGENT_PROFILES

    @router.get("/projects")
    def list_projects(request: Request):
        require_user(request)
        snapshot = get_registry_snapshot()
        return snapshot["projects"]

    @router.post("/projects")
    def add_project(request: Request, body: ProjectCreateRequest = Body(...)):
        require_user(request)
        project = detect_project(body.path, name=body.name, preferred_mode=body.preferred_mode or "hobby")
        return project

    @router.post("/projects/demo-project")
    def create_demo_project(request: Request):
        require_user(request)
        return ensure_demo_project()

    @router.get("/projects/{project_id}")
    def get_project_detail(request: Request, project_id: str):
        project = _require_project(request, project_id)
        return project

    @router.post("/projects/{project_id}/bootstrap-brain")
    def bootstrap_project_brain(request: Request, project_id: str):
        project = _require_project(request, project_id)
        result = bootstrap_brain(project["path"])
        project = update_project_brain_summary(project)
        return {"project": project, "result": result}

    @router.get("/projects/{project_id}/brain")
    def get_project_brain(request: Request, project_id: str):
        project = _require_project(request, project_id)
        files = {}
        for name in list_brain_files(project["path"]):
            try:
                files[name] = get_brain_file(project, name)["content"]
            except Exception:
                files[name] = ""
        queue_info = summarize_queue(files.get("queue.md", ""))
        return {
            "project": project,
            "files": files,
            "queue": queue_info,
        }

    @router.get("/projects/{project_id}/brain/file")
    def read_project_brain_file(request: Request, project_id: str, name: str = Query(..., min_length=1)):
        project = _require_project(request, project_id)
        return get_brain_file(project, name)

    @router.put("/projects/{project_id}/brain/file")
    def write_project_brain_file(request: Request, project_id: str, name: str = Query(..., min_length=1), body: ProjectFileRequest = Body(...)):
        project = _require_project(request, project_id)
        result = update_brain_file(project, name, body.content)
        return result

    @router.post("/projects/{project_id}/analyze")
    def analyze(request: Request, project_id: str):
        project = _require_project(request, project_id)
        mode = project.get("preferred_mode") or "hobby"
        profile = _profile_for_mode(mode, action="analyze")
        return analyze_project(project, mode=mode, profile=profile["id"])

    @router.post("/projects/{project_id}/run-next")
    def run_next(request: Request, project_id: str, body: Dict[str, Any] = Body(default={})):
        project = _require_project(request, project_id)
        brain = get_project(project_id)
        queue_text = ""
        if brain:
            try:
                queue_text = get_brain_file(brain, "queue.md")["content"]
            except Exception:
                queue_text = ""
        queue_info = summarize_queue(queue_text)
        task = next((t for t in queue_info["tasks"] if t["section"] == "NEXT"), None)
        if not task:
            raise HTTPException(400, "No task found in NEXT")
        mode = (body.get("mode") if isinstance(body, dict) else None) or project.get("preferred_mode") or "hobby"
        profile = _profile_for_mode(mode, action="run_next")
        executor = (body.get("executor") if isinstance(body, dict) else None) or "Smoke Runner"
        result = run_next_project(project, task, mode=mode, profile=profile["id"], executor=executor)
        return result

    @router.post("/projects/{project_id}/review")
    def review(request: Request, project_id: str, body: Dict[str, Any] = Body(default={})):
        project = _require_project(request, project_id)
        mode = (body.get("mode") if isinstance(body, dict) else None) or project.get("preferred_mode") or "hobby"
        profile = _profile_for_mode(mode, action="review")
        run_id = (body.get("run_id") if isinstance(body, dict) else None) or ""
        run = get_execution_run(run_id) if run_id else None
        if run and run.get("project_id") != project["id"]:
            raise HTTPException(404, f"Run {run_id} not found for project {project_id}")
        try:
            result = review_project(project, run=run, mode=mode, profile=profile["id"], recommendation=body.get("recommendation") if isinstance(body, dict) else None)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        return result

    @router.get("/projects/{project_id}/runs")
    def list_project_runs(request: Request, project_id: str):
        _require_project(request, project_id)
        return {
            "project_id": project_id,
            "runs": list_execution_runs(project_id),
        }

    @router.get("/projects/{project_id}/runs/{run_id}")
    def get_project_run(request: Request, project_id: str, run_id: str):
        _require_project(request, project_id)
        run = get_execution_run(run_id)
        if not run or run.get("project_id") != project_id:
            raise HTTPException(404, f"Run {run_id} not found")
        return run

    return router
