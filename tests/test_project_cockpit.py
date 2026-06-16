from pathlib import Path
from types import SimpleNamespace

import pytest

import routes.project_routes as project_routes
import src.project_registry as project_registry


@pytest.fixture()
def temp_registry(tmp_path, monkeypatch):
    monkeypatch.setattr(project_registry, "DATA_DIR", str(tmp_path))
    registry_file = tmp_path / "project_registry.json"
    runs_file = tmp_path / "project_runs.json"
    monkeypatch.setattr(project_registry, "REGISTRY_FILE", str(registry_file))
    monkeypatch.setattr(project_registry, "RUNS_FILE", str(runs_file))
    return tmp_path


def _route_endpoint(router, path, method):
    for route in router.routes:
        if route.path == path and method in route.methods:
            return route.endpoint
    raise AssertionError(f"Route not found: {method} {path}")


def test_register_and_bootstrap_brain(temp_registry):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()

    record = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")
    assert record["name"] == "Demo Project"
    assert record["id"].startswith("proj_")
    assert record["brain"]["exists"] is False

    boot = project_registry.bootstrap_brain(str(project_dir))
    assert ".brain" in boot["brain_dir"]
    assert "state.md" in boot["created_files"]

    refreshed = project_registry.get_project(record["id"])
    assert refreshed is not None
    assert refreshed["brain"]["exists"] is True
    assert "state.md" in refreshed["brain"]["state_summary"] or refreshed["brain"]["state_summary"] == ""

    state_path = project_registry.write_brain_file(str(project_dir), "state.md", "# Project State\nCurrent objective: Ship\n")
    assert Path(state_path).exists()
    assert "Current objective: Ship" in project_registry.read_brain_file(str(project_dir), "state.md")


def test_brain_path_traversal_is_rejected(temp_registry):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    project_registry.bootstrap_brain(str(project_dir))

    with pytest.raises(ValueError):
        project_registry.write_brain_file(str(project_dir), "../escape.md", "nope")

    with pytest.raises(ValueError):
        project_registry.read_brain_file(str(project_dir), "handoffs/../../escape.md")


def test_queue_parser_and_route_catalog(temp_registry, monkeypatch):
    queue_text = """# Queue

## NEXT

- [ ] Q001 — Ship cockpit
  - mode: hobby
  - validation: pytest
  - risk: low

## DOING

## DONE

## BLOCKED
- [ ] Q002 — Blocked item
"""
    parsed = project_registry.summarize_queue(queue_text)
    assert parsed["counts"]["NEXT"] == 1
    assert parsed["counts"]["BLOCKED"] == 1
    assert parsed["tasks"][0]["id"] == "Q001"

    router = project_routes.setup_project_routes()
    paths = {route.path for route in router.routes}
    assert "/api/agent-profiles" in paths
    assert "/api/projects" in paths
    assert "/api/projects/demo-project" in paths
    assert "/api/projects/{project_id}/bootstrap-brain" in paths
    assert "/api/projects/{project_id}/runs" in paths
    assert "/api/projects/{project_id}/runs/{run_id}" in paths

    profile_ids = {profile["id"] for profile in project_routes.AGENT_PROFILES}
    assert {"architect", "developer_hobby", "developer_professional", "reviewer"}.issubset(profile_ids)


def test_execution_run_registry_list_and_get(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    run = project_registry.create_execution_run(
        project,
        action="analyze",
        profile="architect",
        mode="hobby",
        summary="analysis",
    )
    assert run["status"] == "created"
    assert Path(run["workspace_path"]).exists()

    listed = project_registry.list_execution_runs(project["id"])
    assert len(listed) == 1
    assert listed[0]["id"] == run["id"]

    fetched = project_registry.get_execution_run(run["id"])
    assert fetched is not None
    assert fetched["project_id"] == project["id"]

    updated = project_registry.update_execution_run(run["id"], status="running", summary="working")
    assert updated["status"] == "running"
    assert updated["summary"] == "working"

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    list_endpoint = _route_endpoint(router, "/api/projects/{project_id}/runs", "GET")
    get_endpoint = _route_endpoint(router, "/api/projects/{project_id}/runs/{run_id}", "GET")

    listed_payload = list_endpoint(SimpleNamespace(), project["id"])
    assert listed_payload["project_id"] == project["id"]
    assert listed_payload["runs"][0]["id"] == run["id"]

    fetched_payload = get_endpoint(SimpleNamespace(), project["id"], run["id"])
    assert fetched_payload["id"] == run["id"]


def test_demo_project_creation(temp_registry, monkeypatch):
    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    endpoint = _route_endpoint(router, "/api/projects/demo-project", "POST")

    project = endpoint(SimpleNamespace())
    assert project["name"] == "Cockpit Demo"
    assert Path(project["path"]).name == "cockpit-demo"
    assert (Path(project["path"]) / "README.md").exists()
    assert (Path(project["path"]) / "scripts" / "validate.py").exists()
    assert "Q001" in project_registry.read_brain_file(project["path"], "queue.md")


def test_analyze_creates_run_and_updates_brain(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    (project_dir / "src").mkdir()
    (project_dir / "src" / "main.py").write_text("print('hello')\n", encoding="utf-8")
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    endpoint = _route_endpoint(router, "/api/projects/{project_id}/analyze", "POST")

    result = endpoint(SimpleNamespace(), project["id"])
    assert result["run"]["action"] == "analyze"
    assert result["run"]["status"] == "completed"
    assert result["project"]["brain"]["exists"] is True

    runs = project_registry.list_execution_runs(project["id"])
    assert len(runs) == 1
    assert runs[0]["status"] == "completed"
    assert any(item["command"].startswith("git -C") for item in result["evidence"] if isinstance(item, dict))


def test_run_next_without_task_returns_useful_error(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    project_registry.bootstrap_brain(str(project_dir))
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    endpoint = _route_endpoint(router, "/api/projects/{project_id}/run-next", "POST")

    with pytest.raises(project_routes.HTTPException) as exc:
        endpoint(SimpleNamespace(), project["id"], {})
    assert exc.value.status_code == 400
    assert "No task found in NEXT" in exc.value.detail


def test_run_next_with_task_creates_handoff_and_run(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    project_registry.bootstrap_brain(str(project_dir))
    project_registry.write_brain_file(
        str(project_dir),
        "queue.md",
        """# Queue

## NEXT

- [ ] Q001 — Ship cockpit
  - mode: hobby
  - validation: python -c \"print('validation ok')\"

## DOING

## DONE

## BLOCKED
""",
    )
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    endpoint = _route_endpoint(router, "/api/projects/{project_id}/run-next", "POST")

    result = endpoint(SimpleNamespace(), project["id"], {})
    assert result["status"] == "ready_for_review"
    assert result["run"]["status"] == "ready_for_review"
    assert result["run"]["handoff_path"].endswith("Q001-handoff.md")
    assert Path(project_dir / ".brain" / "handoffs" / "Q001-handoff.md").exists()
    assert any(item.get("tool") == "smoke-runner" for item in result["evidence"])
    assert any(item.get("command") == "python -c \"print('validation ok')\"" for item in result["evidence"])

    runs = project_registry.list_execution_runs(project["id"])
    assert len(runs) == 1
    assert runs[0]["status"] == "ready_for_review"
    assert runs[0]["executor"] == "Smoke Runner"


def test_review_uses_latest_ready_run_and_writes_file(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    project_registry.bootstrap_brain(str(project_dir))
    project_registry.write_brain_file(
        str(project_dir),
        "queue.md",
        """# Queue

## NEXT

- [ ] Q001 — Ship cockpit
  - mode: hobby

## DOING

## DONE

## BLOCKED
""",
    )
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")
    project = project_registry.update_project_brain_summary(project)

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    run_next = _route_endpoint(router, "/api/projects/{project_id}/run-next", "POST")
    review = _route_endpoint(router, "/api/projects/{project_id}/review", "POST")

    run_result = run_next(SimpleNamespace(), project["id"], {})
    assert run_result["run"]["status"] == "ready_for_review"

    review_result = review(SimpleNamespace(), project["id"], {})
    assert review_result["status"] in {"completed", "ready_for_review"}
    assert review_result["run"]["status"] in {"completed", "ready_for_review"}
    assert review_result["review"]["recommendation"] in {"Accept", "Revise", "Block"}
    assert Path(project_dir / ".brain" / "reviews" / "Q001-review.md").exists()


def test_smoke_runner_demo_flow_creates_demo_workspace_evidence(temp_registry, monkeypatch):
    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    create_demo = _route_endpoint(router, "/api/projects/demo-project", "POST")
    project = create_demo(SimpleNamespace())

    run_next = _route_endpoint(router, "/api/projects/{project_id}/run-next", "POST")
    result = run_next(SimpleNamespace(), project["id"], {"executor": "Smoke Runner", "mode": "hobby"})

    assert result["executor"] == "Smoke Runner"
    assert result["run"]["executor"] == "Smoke Runner"
    assert result["run"]["status"] == "ready_for_review"
    assert result["run"]["review_path"].endswith("Q001-review.md")
    assert any(item.get("tool") == "smoke-runner" for item in result["evidence"])
    workspace_hello = Path(result["run"]["workspace_path"]) / "hello.txt"
    assert workspace_hello.exists()
    assert "hello from smoke runner" in workspace_hello.read_text(encoding="utf-8")
    assert result["validation_notes"]
