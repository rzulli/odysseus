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
    assert "instructions.md" in boot["created_files"]
    assert "sources.md" in boot["created_files"]
    assert "memory.md" in boot["created_files"]

    for name in ("instructions.md", "sources.md", "memory.md"):
        assert (project_dir / ".brain" / name).exists()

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


def test_codemirror_importmap_covers_runtime_brain_editor_modules():
    index_html = Path("static/index.html").read_text(encoding="utf-8")
    required_imports = {
        "@codemirror/autocomplete": "/static/vendor/codemirror-deps/@codemirror/autocomplete/dist/index.js",
        "@codemirror/lang-css": "/static/vendor/codemirror-deps/@codemirror/lang-css/dist/index.js",
        "@codemirror/lang-html": "/static/vendor/codemirror-deps/@codemirror/lang-html/dist/index.js",
        "@codemirror/lang-javascript": "/static/vendor/codemirror-deps/@codemirror/lang-javascript/dist/index.js",
        "@codemirror/lang-json": "/static/vendor/codemirror-deps/@codemirror/lang-json/dist/index.js",
        "@codemirror/lang-markdown": "/static/vendor/codemirror-deps/@codemirror/lang-markdown/dist/index.js",
        "@codemirror/language": "/static/vendor/codemirror-deps/@codemirror/language/dist/index.js",
        "@codemirror/state": "/static/vendor/codemirror-deps/@codemirror/state/dist/index.js",
        "@codemirror/view": "/static/vendor/codemirror-deps/@codemirror/view/dist/index.js",
        "@marijn/find-cluster-break": "/static/vendor/codemirror-deps/@marijn/find-cluster-break/src/index.js",
        "@lezer/common": "/static/vendor/codemirror-deps/@lezer/common/dist/index.js",
        "@lezer/css": "/static/vendor/codemirror-deps/@lezer/css/dist/index.js",
        "@lezer/highlight": "/static/vendor/codemirror-deps/@lezer/highlight/dist/index.js",
        "@lezer/html": "/static/vendor/codemirror-deps/@lezer/html/dist/index.js",
        "@lezer/javascript": "/static/vendor/codemirror-deps/@lezer/javascript/dist/index.js",
        "@lezer/json": "/static/vendor/codemirror-deps/@lezer/json/dist/index.js",
        "@lezer/lr": "/static/vendor/codemirror-deps/@lezer/lr/dist/index.js",
        "@lezer/markdown": "/static/vendor/codemirror-deps/@lezer/markdown/dist/index.js",
        "crelt": "/static/vendor/codemirror-deps/crelt/index.js",
        "style-mod": "/static/vendor/codemirror-deps/style-mod/src/style-mod.js",
        "w3c-keyname": "/static/vendor/codemirror-deps/w3c-keyname/index.js",
    }

    for specifier, target in required_imports.items():
        assert specifier in index_html
        assert target in index_html

    assert Path("static/vendor/codemirror-deps/@marijn/find-cluster-break/src/index.js").exists()
    assert Path("static/vendor/codemirror-deps/@lezer/html/dist/index.js").exists()
    assert Path("static/vendor/codemirror-deps/@lezer/json/dist/index.js").exists()
    assert Path("static/vendor/codemirror-deps/@lezer/javascript/dist/index.js").exists()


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
    assert "/api/projects/clone" in paths
    assert "/api/projects/demo-project" in paths
    assert "/api/projects/{project_id}/bootstrap-brain" in paths
    assert "/api/projects/{project_id}/intelligence" in paths
    assert "/api/projects/{project_id}/intelligence/refresh" in paths
    assert "/api/projects/{project_id}/intelligence/settings" in paths
    assert "/api/projects/{project_id}/runs" in paths
    assert "/api/projects/{project_id}/runs/{run_id}" in paths
    assert "/api/projects/{project_id}/runs/{run_id}/artifacts" in paths
    assert "/api/projects/{project_id}/runs/{run_id}/artifacts/file" in paths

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


def test_run_artifact_routes_list_and_fetch_files(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")
    run = project_registry.create_execution_run(
        project,
        action="codex_run",
        profile="developer_codex",
        mode="hobby",
        summary="artifact test",
    )
    artifact_dir = Path(temp_registry) / "run-artifacts" / project["id"] / run["id"]
    artifact_dir.mkdir(parents=True, exist_ok=True)
    (artifact_dir / "run-report.v2.json").write_text('{"schema_version":"run-report.v2"}', encoding="utf-8")
    (artifact_dir / "raw-events.jsonl").write_text('{"type":"exec"}\n', encoding="utf-8")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    monkeypatch.setattr(project_routes, "_run_artifacts_root", lambda project_id, run_id: artifact_dir)
    router = project_routes.setup_project_routes()
    list_endpoint = _route_endpoint(router, "/api/projects/{project_id}/runs/{run_id}/artifacts", "GET")
    file_endpoint = _route_endpoint(router, "/api/projects/{project_id}/runs/{run_id}/artifacts/file", "GET")

    listed = list_endpoint(SimpleNamespace(), project["id"], run["id"])
    assert listed["run_id"] == run["id"]
    assert any(item["path"] == "run-report.v2.json" for item in listed["artifacts"])

    fetched = file_endpoint(SimpleNamespace(), project["id"], run["id"], "raw-events.jsonl")
    assert fetched["path"] == "raw-events.jsonl"
    assert "exec" in fetched["content"]


def test_workspace_file_routes_list_and_fetch_files(temp_registry, monkeypatch):
    project_dir = temp_registry / "workspace-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    (project_dir / "src").mkdir()
    (project_dir / "src" / "main.gd").write_text('print("hello")\n', encoding="utf-8")
    (project_dir / "project.godot").write_text('[gd_resource type="ConfigFile"]\n', encoding="utf-8")
    (project_dir / ".secret").write_text("hidden\n", encoding="utf-8")
    (project_dir / "runs").mkdir()
    (project_dir / "runs" / "old.log").write_text("legacy runtime file\n", encoding="utf-8")

    project = project_registry.register_project(str(project_dir), name="Workspace Project", preferred_mode="hobby")
    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    list_endpoint = _route_endpoint(router, "/api/projects/{project_id}/workspace/files", "GET")
    file_endpoint = _route_endpoint(router, "/api/projects/{project_id}/workspace/file", "GET")

    listed = list_endpoint(SimpleNamespace(), project["id"])
    paths = {item["path"] for item in listed["files"]}
    assert "src/main.gd" in paths
    assert "project.godot" in paths
    assert ".secret" not in paths
    assert "runs/old.log" not in paths
    assert listed["counts"]["source"] >= 1
    assert listed["counts"]["config"] >= 1

    listed_runtime = list_endpoint(SimpleNamespace(), project["id"], True, False, 500)
    runtime_paths = {item["path"] for item in listed_runtime["files"]}
    assert "runs/old.log" in runtime_paths

    listed_hidden = list_endpoint(SimpleNamespace(), project["id"], False, True, 500)
    hidden_paths = {item["path"] for item in listed_hidden["files"]}
    assert ".secret" in hidden_paths

    fetched = file_endpoint(SimpleNamespace(), project["id"], "src/main.gd")
    assert fetched["path"] == "src/main.gd"
    assert "print" in fetched["content"]
    assert fetched["category"] == "source"


def test_demo_project_creation(temp_registry, monkeypatch):
    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    endpoint = _route_endpoint(router, "/api/projects/demo-project", "POST")

    project = endpoint(SimpleNamespace())
    assert project["name"] == "Cockpit Demo"
    assert Path(project["path"]).name == "cockpit-demo"
    assert Path(project["path"]).parent.name == "projects"
    assert project["source_type"] == "demo"
    assert project["managed_by_odysseus"] is True
    assert (Path(project["path"]) / "README.md").exists()
    assert (Path(project["path"]) / "scripts" / "validate.py").exists()
    assert "Q001" in project_registry.read_brain_file(project["path"], "queue.md")

    second = endpoint(SimpleNamespace())
    assert second["id"] == project["id"]
    snapshot = project_registry.get_registry_snapshot()
    demo_projects = [item for item in snapshot["projects"] if item.get("name") == "Cockpit Demo"]
    assert len(demo_projects) == 1
    assert demo_projects[0]["path"].endswith(r"projects\cockpit-demo") or demo_projects[0]["path"].endswith("/projects/cockpit-demo")


def test_demo_intelligence_is_limited_and_avoids_brain_noise(temp_registry, monkeypatch):
    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    endpoint = _route_endpoint(router, "/api/projects/demo-project", "POST")

    project = endpoint(SimpleNamespace())
    brain_dir = Path(project["path"]) / ".brain"
    (brain_dir / "reviews").mkdir(parents=True, exist_ok=True)
    (brain_dir / "handoffs").mkdir(parents=True, exist_ok=True)
    (brain_dir / "intelligence").mkdir(parents=True, exist_ok=True)
    (brain_dir / "reviews" / "noise.md").write_text("TODO: noisy review\n", encoding="utf-8")
    (brain_dir / "handoffs" / "noise.md").write_text("TODO: noisy handoff\n", encoding="utf-8")

    import src.project_intelligence as project_intelligence

    snapshot = project_intelligence.get_project_intelligence(project)

    assert snapshot["issue_radar"]["available"] is False
    assert "not applicable" in snapshot["issue_radar"].get("status", "").lower()
    assert snapshot["debt"]["available"] is False
    assert "limited" in snapshot["debt"].get("status", "").lower()
    assert snapshot["debt"]["findings"] == []


def test_mounted_project_allowlist_and_metadata(temp_registry):
    managed_dir = temp_registry / "projects" / "mounted-repo"
    managed_dir.mkdir(parents=True)
    project = project_registry.create_mounted_project(
        str(managed_dir),
        name="Mounted Repo",
        preferred_mode="professional",
        host_path_hint=r"C:\\Users\\Jabuticaba\\Documents\\odysseus-data\\projects\\mounted-repo",
    )

    assert project["source_type"] == "mounted_folder"
    assert project["path"] == str(managed_dir.resolve())
    assert project["container_path"] == project["path"]
    assert project["host_path_hint"].endswith("mounted-repo")
    assert project["preferred_mode"] == "professional"
    assert project["settings"]["preferred_mode"] == "hobby"


def test_project_record_keeps_container_and_host_paths_distinct(temp_registry):
    managed_dir = temp_registry / "projects" / "hosted-repo"
    managed_dir.mkdir(parents=True)
    record = project_registry.register_project(
        str(managed_dir),
        name="Hosted Repo",
        preferred_mode="hobby",
        host_path_hint=r"C:\\Users\\Jabuticaba\\Documents\\odysseus-data\\projects\\hosted-repo",
    )

    assert record["container_path"] == str(managed_dir.resolve())
    assert record["path"] == record["container_path"]
    assert record["host_path_hint"] != record["container_path"]
    assert record["settings"]["brain_versioning"] == "tracked"


def test_project_registry_detects_code_repo_and_self_managed(temp_registry):
    project_dir = temp_registry / "odysseus-repo"
    (project_dir / "routes").mkdir(parents=True)
    (project_dir / "src").mkdir(parents=True)
    (project_dir / "static" / "js").mkdir(parents=True)
    (project_dir / ".git").mkdir()
    (project_dir / "app.py").write_text("print('odysseus')\n", encoding="utf-8")
    (project_dir / "routes" / "project_routes.py").write_text("# routes\n", encoding="utf-8")
    (project_dir / "src" / "project_registry.py").write_text("# registry\n", encoding="utf-8")
    (project_dir / "static" / "js" / "projectCockpit.js").write_text("// cockpit\n", encoding="utf-8")

    project = project_registry.register_project(str(project_dir), name="Odysseus", preferred_mode="hobby")

    assert project["project_type"] == "code_repo"
    assert project["capabilities"]["git"] is True
    assert project["capabilities"]["github"] is True
    assert project["capabilities"]["validation"] is True
    assert project["capabilities"]["ux_scan"] is True
    assert project["capabilities"]["self_managed"] is True
    assert project["repo_intelligence_enabled"] is True


def test_project_intelligence_refresh_writes_snapshot_files(temp_registry, monkeypatch):
    project_dir = temp_registry / "odysseus-repo"
    (project_dir / "routes").mkdir(parents=True)
    (project_dir / "src").mkdir(parents=True)
    (project_dir / "static" / "js").mkdir(parents=True)
    (project_dir / ".git").mkdir()
    (project_dir / "app.py").write_text("print('odysseus')\n", encoding="utf-8")
    (project_dir / "routes" / "project_routes.py").write_text("# routes\n", encoding="utf-8")
    (project_dir / "src" / "project_registry.py").write_text("# registry\n", encoding="utf-8")
    (project_dir / "static" / "js" / "projectCockpit.js").write_text("// cockpit\n", encoding="utf-8")
    project_registry.bootstrap_brain(str(project_dir))
    project = project_registry.register_project(str(project_dir), name="Odysseus", preferred_mode="hobby")

    import src.project_intelligence as project_intelligence

    def fake_run_command(command, cwd, timeout=12):
        key = tuple(command[3:])
        outputs = {
            ("status", "--short"): " M static/js/projectCockpit.js\n",
            ("branch", "--all", "--verbose"): "* main abc123 initial\n  remotes/origin/main def456 origin/main\n",
            ("remote", "-v"): "origin https://github.com/openai/odysseus.git (fetch)\norigin https://github.com/openai/odysseus.git (push)\n",
            ("log", "--oneline", "-n", "20"): "abc123 initial commit\n",
            ("diff", "--stat"): " static/js/projectCockpit.js | 2 ++\n 1 file changed, 2 insertions(+)\n",
            ("rev-parse", "--show-toplevel"): str(project_dir.resolve()) + "\n",
            ("rev-parse", "--abbrev-ref", "HEAD"): "main\n",
        }
        return {
            "command": " ".join(command),
            "cwd": cwd,
            "exit_code": 0,
            "stdout": outputs.get(key, ""),
            "stderr": "",
        }

    monkeypatch.setattr(project_intelligence, "_run_command", fake_run_command)
    monkeypatch.setattr(project_intelligence, "_fetch_json", lambda *args, **kwargs: (None, "offline"))

    result = project_intelligence.refresh_project_intelligence(project)

    intelligence_dir = project_dir / ".brain" / "intelligence"
    expected_files = [
        "project_status.md",
        "brain_health.md",
        "source_map.md",
        "branch_map.md",
        "remote_radar.md",
        "issue_radar.md",
        "debt_radar.md",
        "improvement_queue.md",
        "intelligence_review.md",
    ]
    for name in expected_files:
        assert (intelligence_dir / name).exists()

    assert result["run"]["action"] == "refresh_intelligence"
    assert result["run"]["status"] == "completed"
    assert any(item.get("tool") == "intelligence-writer" for item in result["evidence"])
    assert result["snapshot"]["git"]["current_branch"] == "main"
    assert result["snapshot"]["remote"]["status"] == "Remote unavailable. Local intelligence still available."
    assert result["snapshot"]["issue_radar"]["available"] is False


def test_intelligence_route_handles_remote_unavailable(temp_registry, monkeypatch):
    project_dir = temp_registry / "odysseus-repo"
    (project_dir / "routes").mkdir(parents=True)
    (project_dir / "src").mkdir(parents=True)
    (project_dir / "static" / "js").mkdir(parents=True)
    (project_dir / ".git").mkdir()
    (project_dir / "app.py").write_text("print('odysseus')\n", encoding="utf-8")
    (project_dir / "routes" / "project_routes.py").write_text("# routes\n", encoding="utf-8")
    (project_dir / "src" / "project_registry.py").write_text("# registry\n", encoding="utf-8")
    (project_dir / "static" / "js" / "projectCockpit.js").write_text("// cockpit\n", encoding="utf-8")
    project = project_registry.register_project(str(project_dir), name="Odysseus", preferred_mode="hobby")

    import src.project_intelligence as project_intelligence

    monkeypatch.setattr(project_intelligence, "_run_command", lambda command, cwd, timeout=12: {
        "command": " ".join(command),
        "cwd": cwd,
        "exit_code": 0,
        "stdout": "",
        "stderr": "",
    })
    monkeypatch.setattr(project_intelligence, "_fetch_json", lambda *args, **kwargs: (None, "offline"))

    snapshot = project_intelligence.get_project_intelligence(project)

    assert snapshot["remote"]["status"] == "Remote unavailable. Local intelligence still available."
    assert snapshot["issue_radar"]["available"] is False
    assert snapshot["debt"]["available"] is True


def test_project_settings_route_round_trip(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    project_registry.bootstrap_brain(str(project_dir))
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    get_endpoint = _route_endpoint(router, "/api/projects/{project_id}/settings", "GET")
    put_endpoint = _route_endpoint(router, "/api/projects/{project_id}/settings", "PUT")

    payload = get_endpoint(SimpleNamespace(), project["id"])
    assert payload["settings"]["preferred_mode"] == "hobby"

    updated = put_endpoint(
        SimpleNamespace(),
        project["id"],
        project_routes.ProjectSettingsUpdateRequest(
            preferred_mode="professional",
            default_validation="python -m pytest",
            allowed_validation_commands=["python -m pytest"],
            brain_versioning="ignored",
        ),
    )
    assert updated["settings"]["preferred_mode"] == "professional"
    refreshed = project_registry.get_project(project["id"])
    assert refreshed["preferred_mode"] == "professional"
    assert refreshed["settings"]["brain_versioning"] == "ignored"


def test_queue_endpoints_parse_add_and_move(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    project_registry.bootstrap_brain(str(project_dir))
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    get_queue = _route_endpoint(router, "/api/projects/{project_id}/queue", "GET")
    add_task = _route_endpoint(router, "/api/projects/{project_id}/queue/tasks", "POST")
    move_task = _route_endpoint(router, "/api/projects/{project_id}/queue/tasks/{task_id}/move", "POST")

    queue_payload = get_queue(SimpleNamespace(), project["id"])
    assert queue_payload["parse_ok"] is True
    assert queue_payload["counts"]["NEXT"] == 0

    added = add_task(
        SimpleNamespace(),
        project["id"],
        project_routes.ProjectQueueTaskCreateRequest(
            title="Criar arquivo hello.txt",
            mode="smoke",
            validation="python scripts/validate.py",
            risk="low",
            notes="tarefa de teste",
        ),
    )
    assert added["task_id"] == "Q001"
    assert "Q001" in added["content"]

    moved = move_task(
        SimpleNamespace(),
        project["id"],
        "Q001",
        project_routes.ProjectQueueMoveRequest(target_section="DOING"),
    )
    assert moved["task"]["section"] == "DOING"
    assert moved["queue"]["counts"]["DOING"] == 1


def test_validation_recipe_resolution_and_restrictions(temp_registry):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    project_registry.bootstrap_brain(str(project_dir))
    project_registry.write_brain_file(
        str(project_dir),
        "validation.md",
        """# Validation

## Default

```bash
python scripts/validate.py
```

## Recipes

### Smoke

```bash
python scripts/validate.py
```
""",
    )
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    resolved = project_registry.resolve_validation_command(project, {"validation": "Smoke"})
    assert resolved["status"] == "configured"
    assert resolved["command"] == "python scripts/validate.py"

    project_registry.save_project_settings(
        project,
        {
            "allowed_validation_commands": ["python -m pytest"],
            "default_validation": "python -m pytest",
        },
    )
    allowed = project_registry.resolve_validation_command(project, None)
    assert allowed["command"] == "python -m pytest"

    project_registry.save_project_settings(
        project,
        {
            "allowed_validation_commands": ["python -m pytest"],
            "default_validation": "python -m pytest",
        },
    )
    invalid = project_registry.resolve_validation_command(project, {"validation": "python -m pip install something"})
    assert invalid["status"] == "invalid"
    assert "not allowed" in invalid["error"]


def test_health_endpoint_reports_warnings(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    health_endpoint = _route_endpoint(router, "/api/projects/{project_id}/health", "GET")

    health = health_endpoint(SimpleNamespace(), project["id"])
    assert health["project_exists"] is True
    assert health["is_git_repo"] is True
    assert health["brain_exists"] is False
    assert health["validation_configured"] is False
    assert "Validation not configured" in health["warnings"]


def test_run_lifecycle_actions_update_status_and_brain(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    (project_dir / ".git").mkdir()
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
    run = project_registry.create_execution_run(project, action="run_next", profile="developer_hobby", mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    accept = _route_endpoint(router, "/api/projects/{project_id}/runs/{run_id}/accept", "POST")
    revise = _route_endpoint(router, "/api/projects/{project_id}/runs/{run_id}/request-revision", "POST")
    block = _route_endpoint(router, "/api/projects/{project_id}/runs/{run_id}/block", "POST")
    reject = _route_endpoint(router, "/api/projects/{project_id}/runs/{run_id}/reject", "POST")

    accepted = accept(SimpleNamespace(), project["id"], run["id"], {"reason": "Looks good"})
    assert accepted["status"] == "accepted"
    assert "Looks good" in accepted["summary"]
    assert "Looks good" in project_registry.read_brain_file(str(project_dir), "changelog.md")

    revised = revise(SimpleNamespace(), project["id"], run["id"], {"reason": "Need tweak"})
    assert revised["status"] == "needs_revision"

    blocked = block(SimpleNamespace(), project["id"], run["id"], {"reason": "Blocked by dependency"})
    assert blocked["status"] == "blocked"

    rejected = reject(SimpleNamespace(), project["id"], run["id"], {"reason": "Rejecting"})
    assert rejected["status"] == "rejected"

    outside_dir = temp_registry / "elsewhere"
    outside_dir.mkdir()
    with pytest.raises(ValueError, match="Projects must live in /app/data/projects"):
        project_registry.create_mounted_project(str(outside_dir), name="Outside")

    with pytest.raises(ValueError, match="(Windows path|Projects must live in /app/data/projects)"):
        project_registry.create_mounted_project(r"C:\\Users\\Jabuticaba\\repo", name="Windows")


def test_clone_project_repository_uses_managed_root(temp_registry, monkeypatch):
    calls = []

    def fake_run(command, cwd, capture_output, text, timeout, check):
        target = Path(command[-1])
        target.mkdir(parents=True, exist_ok=True)
        (target / ".git").mkdir()
        calls.append({"command": command, "cwd": cwd})
        return SimpleNamespace(returncode=0, stdout="cloned", stderr="")

    monkeypatch.setattr(project_registry.subprocess, "run", fake_run)

    project = project_registry.clone_project_repository(
        "https://github.com/user/cool-repo.git",
        name="Cool Repo",
        branch="main",
        preferred_mode="hobby",
    )

    assert calls
    assert calls[0]["command"][:2] == ["git", "clone"]
    assert calls[0]["cwd"] == str((temp_registry / "projects").resolve())
    assert project["source_type"] == "git_clone"
    assert project["managed_by_odysseus"] is True
    assert project["path"].startswith(str((temp_registry / "projects").resolve()))
    assert project["branch"] == "main"


def test_clone_existing_project_requires_confirmation(temp_registry, monkeypatch):
    target = temp_registry / "projects" / "cool-repo"
    target.mkdir(parents=True)
    (target / ".git").mkdir()

    with pytest.raises(ValueError, match="already exists"):
        project_registry.clone_project_repository("https://github.com/user/cool-repo.git", name="Cool Repo")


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
    assert result["run"]["validation"]["status"] == "passed"
    assert result["project"]["brain"]["exists"] is True

    runs = project_registry.list_execution_runs(project["id"])
    assert len(runs) == 1
    assert runs[0]["status"] == "completed"
    assert any(item["command"].startswith("git -C") for item in result["evidence"] if isinstance(item, dict))


def test_analyze_demo_project_uses_informational_validation(temp_registry, monkeypatch):
    project_dir = temp_registry / "demo-project"
    project_dir.mkdir()
    project_registry.bootstrap_brain(str(project_dir))
    project = project_registry.register_project(str(project_dir), name="Demo Project", preferred_mode="hobby")

    monkeypatch.setattr(project_routes, "require_user", lambda request: object())
    router = project_routes.setup_project_routes()
    endpoint = _route_endpoint(router, "/api/projects/{project_id}/analyze", "POST")

    result = endpoint(SimpleNamespace(), project["id"])
    assert result["run"]["status"] == "completed"
    assert result["run"]["validation"]["status"] == "not_applicable"
    assert result["run"]["validation"]["exit_code"] is None
    assert result["run"]["validation"]["command"] == "n/a"
    assert result["project"]["brain"]["exists"] is True
    assert all("Not a git repository" not in (item.get("stderr", "") if isinstance(item, dict) else "") for item in result["evidence"])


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
