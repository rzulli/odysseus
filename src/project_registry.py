"""Project registry and .brain helpers for the Project Cockpit flow."""

from __future__ import annotations

import json
import logging
import os
import re
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from core.atomic_io import atomic_write_json, atomic_write_text
from core.constants import DATA_DIR

logger = logging.getLogger(__name__)

REGISTRY_FILE = os.path.join(DATA_DIR, "project_registry.json")
RUNS_FILE = os.path.join(DATA_DIR, "project_runs.json")
DEMO_PROJECT_DIR = os.path.join(DATA_DIR, "demo_projects", "cockpit-demo")

PROJECT_DEFAULTS = {
    "brain_manager_profile": "architect",
    "developer_profile_hobby": "developer_qwen",
    "developer_profile_professional": "developer_codex",
    "reviewer_profile": "reviewer",
}

PROJECT_PERMISSIONS = {
    "brain_read": True,
    "brain_write": True,
    "workspace_write": True,
    "shell": True,
    "mcp": False,
}

ALLOWED_BRAIN_ROOT_FILES = {
    "state.md",
    "queue.md",
    "decisions.md",
    "architecture.md",
    "changelog.md",
}

ALLOWED_BRAIN_DIRS = {"handoffs", "reviews"}

DEMO_QUEUE_TEMPLATE = """# Queue

## NEXT

- [ ] Q001 — Criar arquivo hello.txt
  - mode: hobby
  - validation: python scripts/validate.py
  - risk: low
  - notes: tarefa demo para validar fluxo do cockpit

## DOING

## DONE

## BLOCKED
"""

DEMO_README = """# Cockpit Demo Project

This project exists to validate the Project Cockpit UI/UX without a complex
model integration.

The smoke runner creates `hello.txt` in its workspace and runs the validation
script from this repo.
"""

DEMO_VALIDATE_SCRIPT = """from pathlib import Path
import os
import sys


def main() -> int:
    workspace = os.environ.get("ODYSSEUS_WORKSPACE")
    if not workspace:
        print("ODYSSEUS_WORKSPACE is required", file=sys.stderr)
        return 1
    target = Path(workspace) / "hello.txt"
    if not target.exists():
        print(f"Missing file: {target}", file=sys.stderr)
        return 1
    content = target.read_text(encoding="utf-8").strip()
    if "hello" not in content.lower():
        print("hello.txt does not contain the expected text", file=sys.stderr)
        return 1
    print("VALIDATION_OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
"""

DEFAULT_BRAIN_FILES = {
    "state.md": """# Project State

Last updated:
Current objective:
Current status:
Next milestone:
Risks:
""",
    "queue.md": """# Queue

## NEXT

## DOING

## DONE

## BLOCKED
""",
    "decisions.md": "# Decisions\n",
    "architecture.md": "# Architecture\n",
    "changelog.md": "# Changelog\n",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _normalize_path(path: str) -> str:
    return str(Path(path).expanduser().resolve())


def _project_id_for_path(path: str) -> str:
    norm = _normalize_path(path).lower()
    return f"proj_{uuid.uuid5(uuid.NAMESPACE_URL, norm).hex[:12]}"


def _project_brain_dir(path: str) -> str:
    return os.path.join(_normalize_path(path), ".brain")


def _safe_rel_brain_path(name: str) -> Optional[Path]:
    if not name:
        return None
    rel = Path(name)
    if rel.is_absolute():
        return None
    if any(part == ".." for part in rel.parts):
        return None
    if not rel.parts:
        return None
    top = rel.parts[0]
    if top in ALLOWED_BRAIN_ROOT_FILES:
        return rel
    if top in ALLOWED_BRAIN_DIRS and len(rel.parts) >= 2:
        return rel
    return None


def _brain_file_path(project_path: str, name: str) -> Path:
    rel = _safe_rel_brain_path(name)
    if rel is None:
        raise ValueError(f"Invalid brain file name: {name}")
    base = Path(_project_brain_dir(project_path)).resolve()
    target = (base / rel).resolve()
    try:
        if target != base and base not in target.parents:
            raise ValueError(f"Path escapes .brain: {name}")
    except Exception as exc:
        raise ValueError(f"Invalid brain file path: {name}") from exc
    return target


def _is_git_repo(path: str) -> bool:
    path = _normalize_path(path)
    git_dir = os.path.join(path, ".git")
    if os.path.isdir(git_dir) or os.path.isfile(git_dir):
        return True
    try:
        proc = subprocess.run(
            ["git", "-C", path, "rev-parse", "--is-inside-work-tree"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        return proc.returncode == 0 and "true" in (proc.stdout or "").lower()
    except Exception:
        return False


def _run_command(command: List[str], cwd: str, timeout: int = 8) -> Dict[str, Any]:
    try:
        proc = subprocess.run(
            command,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return {
            "command": " ".join(command),
            "cwd": cwd,
            "exit_code": proc.returncode,
            "stdout": (proc.stdout or "")[:10_000],
            "stderr": (proc.stderr or "")[:10_000],
        }
    except Exception as exc:
        return {
            "command": " ".join(command),
            "cwd": cwd,
            "exit_code": 1,
            "stdout": "",
            "stderr": str(exc),
        }


def _run_shell_command(command: str, cwd: str, timeout: int = 30, *, env: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    try:
        proc = subprocess.run(
            command,
            cwd=cwd,
            shell=True,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
            env={**os.environ, **(env or {})},
        )
        return {
            "command": command,
            "cwd": cwd,
            "exit_code": proc.returncode,
            "stdout": (proc.stdout or "")[:10_000],
            "stderr": (proc.stderr or "")[:10_000],
        }
    except Exception as exc:
        return {
            "command": command,
            "cwd": cwd,
            "exit_code": 1,
            "stdout": "",
            "stderr": str(exc),
        }


def _load_registry() -> Dict[str, Any]:
    try:
        with open(REGISTRY_FILE, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (FileNotFoundError, json.JSONDecodeError):
        data = {}
    projects = data.get("projects")
    if not isinstance(projects, list):
        projects = []
    return {
        "projects": projects,
        "updated_at": data.get("updated_at") or _now_iso(),
    }


def save_registry(data: Dict[str, Any]) -> None:
    payload = dict(data)
    payload["updated_at"] = _now_iso()
    atomic_write_json(REGISTRY_FILE, payload, indent=2)


def list_registry_projects() -> List[Dict[str, Any]]:
    return list(_load_registry()["projects"])


def _load_runs() -> Dict[str, Any]:
    try:
        with open(RUNS_FILE, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (FileNotFoundError, json.JSONDecodeError):
        data = {}
    runs = data.get("runs")
    if not isinstance(runs, list):
        runs = []
    return {
        "runs": runs,
        "updated_at": data.get("updated_at") or _now_iso(),
    }


def save_runs(data: Dict[str, Any]) -> None:
    payload = dict(data)
    payload["updated_at"] = _now_iso()
    atomic_write_json(RUNS_FILE, payload, indent=2)


def _persist_run(run: Dict[str, Any]) -> None:
    data = _load_runs()
    runs = data["runs"]
    for idx, existing in enumerate(runs):
        if existing.get("id") == run["id"]:
            runs[idx] = run
            break
    else:
        runs.append(run)
    save_runs(data)


def _run_workspace_dir(run_id: str) -> str:
    return os.path.join(DATA_DIR, "workspaces", run_id)


def _demo_project_path() -> str:
    return _normalize_path(DEMO_PROJECT_DIR)


def ensure_demo_project() -> Dict[str, Any]:
    demo_path = Path(_demo_project_path())
    demo_path.mkdir(parents=True, exist_ok=True)
    (demo_path / "scripts").mkdir(parents=True, exist_ok=True)
    bootstrap_brain(str(demo_path))
    atomic_write_text(str(demo_path / "README.md"), DEMO_README)
    atomic_write_text(str(demo_path / "scripts" / "validate.py"), DEMO_VALIDATE_SCRIPT)
    write_brain_file(str(demo_path), "queue.md", DEMO_QUEUE_TEMPLATE)
    state_content = "\n".join([
        "# Project State",
        "",
        f"Last updated: {_now_iso()}",
        "Current objective: Evaluate the Project Cockpit UI/UX with a smoke-run demo.",
        "Current status: Demo project ready.",
        "Next milestone: Run Analyze, Smoke Runner, and Review.",
        "Risks: Demo uses a simplified executor on purpose.",
        "",
    ])
    write_brain_file(str(demo_path), "state.md", state_content)
    write_brain_file(str(demo_path), "decisions.md", "# Decisions\n- Demo Project is for UI/UX validation.\n")
    write_brain_file(str(demo_path), "architecture.md", "# Architecture\n- Smoke Runner writes to its own workspace.\n")
    write_brain_file(str(demo_path), "changelog.md", "# Changelog\n- Demo project initialized.\n")
    project = detect_project(str(demo_path), name="Cockpit Demo", preferred_mode="hobby")
    project["brain"] = summarize_brain(project["path"])
    project["updated_at"] = _now_iso()
    _persist_project(project)
    return project


def _compose_run_record(
    project: Dict[str, Any],
    *,
    action: str,
    profile: str,
    mode: str,
    executor: str = "Smoke Runner",
    task: Optional[Dict[str, Any]] = None,
    existing: Optional[Dict[str, Any]] = None,
    summary: str = "",
) -> Dict[str, Any]:
    existing = existing or {}
    run_id = existing.get("id") or f"run_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    task = task or {}
    record = {
        "id": run_id,
        "project_id": project["id"],
        "task_id": existing.get("task_id") or task.get("id") or "",
        "task_title": existing.get("task_title") or task.get("title") or "",
        "action": action,
        "profile": profile,
        "mode": (mode or "hobby").lower(),
        "executor": existing.get("executor") or executor,
        "status": existing.get("status") or "created",
        "workspace_path": existing.get("workspace_path") or _run_workspace_dir(run_id),
        "created_at": existing.get("created_at") or now,
        "updated_at": now,
        "handoff_path": existing.get("handoff_path") or "",
        "review_path": existing.get("review_path") or "",
        "validation": existing.get("validation") or {
            "command": "",
            "exit_code": None,
            "stdout": "",
            "stderr": "",
        },
        "evidence": list(existing.get("evidence") or []),
        "summary": summary or existing.get("summary") or "",
    }
    if existing.get("error"):
        record["error"] = existing["error"]
    if existing.get("result"):
        record["result"] = existing["result"]
    return record


def create_execution_run(
    project: Dict[str, Any],
    *,
    action: str,
    profile: str,
    mode: str,
    executor: str = "Smoke Runner",
    task: Optional[Dict[str, Any]] = None,
    summary: str = "",
) -> Dict[str, Any]:
    run = _compose_run_record(project, action=action, profile=profile, mode=mode, executor=executor, task=task, summary=summary)
    Path(run["workspace_path"]).mkdir(parents=True, exist_ok=True)
    _persist_run(run)
    return run


def list_execution_runs(project_id: str) -> List[Dict[str, Any]]:
    data = _load_runs()
    runs = [dict(run) for run in data["runs"] if run.get("project_id") == project_id]
    runs.sort(key=lambda item: (item.get("updated_at") or item.get("created_at") or ""), reverse=True)
    return runs


def get_execution_run(run_id: str) -> Optional[Dict[str, Any]]:
    data = _load_runs()
    for run in data["runs"]:
        if run.get("id") == run_id:
            return dict(run)
    return None


def update_execution_run(run_id: str, **updates: Any) -> Dict[str, Any]:
    data = _load_runs()
    runs = data["runs"]
    for idx, existing in enumerate(runs):
        if existing.get("id") == run_id:
            updated = dict(existing)
            for key, value in updates.items():
                if key == "validation" and isinstance(value, dict):
                    current = dict(updated.get("validation") or {})
                    current.update(value)
                    updated["validation"] = current
                elif key == "evidence" and isinstance(value, list):
                    updated["evidence"] = value
                else:
                    updated[key] = value
            updated["updated_at"] = _now_iso()
            runs[idx] = updated
            save_runs(data)
            return updated
    raise KeyError(run_id)


def _project_profile_for_action(project: Dict[str, Any], action: str, mode: str) -> Tuple[str, str]:
    action = (action or "").lower()
    mode = (mode or project.get("preferred_mode") or "hobby").lower()
    if action == "analyze":
        return "architect", "hobby"
    if action == "review":
        return "reviewer", mode
    if mode == "professional":
        return "developer_professional", "professional"
    return "developer_hobby", "hobby"


def _append_run_evidence(run: Dict[str, Any], item: Dict[str, Any]) -> Dict[str, Any]:
    evidence = list(run.get("evidence") or [])
    evidence.append(item)
    return update_execution_run(run["id"], evidence=evidence)


def _compose_project_record(
    path: str,
    *,
    name: Optional[str] = None,
    preferred_mode: str = "hobby",
    existing: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    path = _normalize_path(path)
    now = _now_iso()
    existing = existing or {}
    project_id = existing.get("id") or _project_id_for_path(path)
    record = {
        "id": project_id,
        "name": name or existing.get("name") or Path(path).name or project_id,
        "path": path,
        "created_at": existing.get("created_at") or now,
        "updated_at": now,
        "preferred_mode": (preferred_mode or existing.get("preferred_mode") or "hobby").lower(),
        "permissions": {**PROJECT_PERMISSIONS, **(existing.get("permissions") or {})},
        "defaults": {**PROJECT_DEFAULTS, **(existing.get("defaults") or {})},
        "brain": {
            "exists": False,
            "last_updated_at": None,
            "state_summary": "",
            "queue_count": 0,
            "blocked_count": 0,
        },
        "last_validation": {
            "status": "unknown",
            "command": "",
            "at": None,
        },
    }
    if existing.get("brain"):
        record["brain"].update(existing["brain"])
    if existing.get("last_validation"):
        record["last_validation"].update(existing["last_validation"])
    if existing.get("preferred_mode"):
        record["preferred_mode"] = existing["preferred_mode"]
    return record


def register_project(path: str, *, name: Optional[str] = None, preferred_mode: str = "hobby") -> Dict[str, Any]:
    path = _normalize_path(path)
    if not os.path.isdir(path):
        raise ValueError(f"Project path does not exist or is not a directory: {path}")
    data = _load_registry()
    projects = data["projects"]
    pid = _project_id_for_path(path)
    existing = next((p for p in projects if p.get("id") == pid), None)
    record = _compose_project_record(path, name=name, preferred_mode=preferred_mode, existing=existing)
    record["brain"] = summarize_brain(record["path"])
    if existing:
        projects[projects.index(existing)] = record
    else:
        projects.append(record)
    save_registry(data)
    return record


def get_project(project_id: str) -> Optional[Dict[str, Any]]:
    data = _load_registry()
    for proj in data["projects"]:
        if proj.get("id") == project_id:
            proj = dict(proj)
            proj["brain"] = summarize_brain(proj["path"])
            return proj
    return None


def _persist_project(project: Dict[str, Any]) -> None:
    data = _load_registry()
    projects = data["projects"]
    for idx, proj in enumerate(projects):
        if proj.get("id") == project["id"]:
            projects[idx] = project
            break
    else:
        projects.append(project)
    save_registry(data)


def bootstrap_brain(project_path: str) -> Dict[str, Any]:
    path = _normalize_path(project_path)
    brain_dir = Path(_project_brain_dir(path))
    brain_dir.mkdir(parents=True, exist_ok=True)
    created = []
    for name, content in DEFAULT_BRAIN_FILES.items():
        target = brain_dir / name
        if not target.exists():
            atomic_write_text(str(target), content)
            created.append(name)
    for sub in ALLOWED_BRAIN_DIRS:
        (brain_dir / sub).mkdir(parents=True, exist_ok=True)
    return {
        "brain_dir": str(brain_dir),
        "created_files": created,
    }


def read_brain_file(project_path: str, name: str) -> str:
    target = _brain_file_path(project_path, name)
    try:
        with open(target, "r", encoding="utf-8") as fh:
            return fh.read()
    except FileNotFoundError:
        return ""


def write_brain_file(project_path: str, name: str, content: str) -> str:
    target = _brain_file_path(project_path, name)
    target.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(str(target), content)
    return str(target)


def list_brain_files(project_path: str) -> List[str]:
    root = Path(_project_brain_dir(project_path))
    if not root.exists():
        return []
    files: List[str] = []
    for rel_name in sorted(ALLOWED_BRAIN_ROOT_FILES):
        if (root / rel_name).exists():
            files.append(rel_name)
    for folder in sorted(ALLOWED_BRAIN_DIRS):
        folder_path = root / folder
        if not folder_path.exists():
            continue
        for entry in sorted(folder_path.glob("*.md")):
            files.append(f"{folder}/{entry.name}")
    return files


def summarize_queue(queue_text: str) -> Dict[str, Any]:
    sections: Dict[str, List[List[str]]] = {"NEXT": [], "DOING": [], "DONE": [], "BLOCKED": []}
    current = None
    blocks: List[List[str]] = []
    block: List[str] = []
    for raw_line in queue_text.splitlines():
        line = raw_line.rstrip("\n")
        sec_match = re.match(r"^##\s+([A-Z]+)\s*$", line.strip())
        if sec_match:
            if current and block:
                blocks.append(block)
                block = []
            if current and blocks is not None:
                sections[current] = blocks
            current = sec_match.group(1)
            blocks = []
            block = []
            continue
        if current not in sections:
            continue
        if not line.strip():
            if block:
                blocks.append(block)
                block = []
            continue
        block.append(line)
    if current in sections:
        if block:
            blocks.append(block)
        sections[current] = blocks

    task_re = re.compile(r"^- \[[ xX]\]\s*(?P<id>[^—-]+)\s*[—-]\s*(?P<title>.+)$")
    tasks = []
    for sec_name, sec_blocks in sections.items():
        for block in sec_blocks:
            first = block[0].strip() if block else ""
            match = task_re.match(first)
            if not match:
                continue
            task = {
                "id": match.group("id").strip(),
                "title": match.group("title").strip(),
                "section": sec_name,
                "raw": "\n".join(block),
            }
            for line in block[1:]:
                clean = line.strip()
                if clean.startswith("- mode:"):
                    task["mode"] = clean.split(":", 1)[1].strip()
                elif clean.startswith("- validation:"):
                    task["validation"] = clean.split(":", 1)[1].strip()
                elif clean.startswith("- risk:"):
                    task["risk"] = clean.split(":", 1)[1].strip()
                elif clean.startswith("- notes:"):
                    task["notes"] = clean.split(":", 1)[1].strip()
            tasks.append(task)
    return {
        "sections": sections,
        "tasks": tasks,
        "counts": {name: len(blocks) for name, blocks in sections.items()},
    }


def _render_queue(sections: Dict[str, List[List[str]]]) -> str:
    order = ["NEXT", "DOING", "DONE", "BLOCKED"]
    lines = ["# Queue", ""]
    for sec in order:
        lines.append(f"## {sec}")
        lines.append("")
        for block in sections.get(sec, []):
            lines.extend(block)
            lines.append("")
        if lines and lines[-1] != "":
            lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def load_brain_snapshot(project_path: str) -> Dict[str, Any]:
    root = _normalize_path(project_path)
    state_text = read_brain_file(root, "state.md") if os.path.exists(_project_brain_dir(root)) else ""
    queue_text = read_brain_file(root, "queue.md") if os.path.exists(_project_brain_dir(root)) else ""
    decisions_text = read_brain_file(root, "decisions.md") if os.path.exists(_project_brain_dir(root)) else ""
    architecture_text = read_brain_file(root, "architecture.md") if os.path.exists(_project_brain_dir(root)) else ""
    changelog_text = read_brain_file(root, "changelog.md") if os.path.exists(_project_brain_dir(root)) else ""
    queue_info = summarize_queue(queue_text or "# Queue\n")
    state_summary = _extract_state_summary(state_text)
    return {
        "exists": os.path.isdir(_project_brain_dir(root)),
        "last_updated_at": _brain_last_updated(root),
        "state_summary": state_summary,
        "queue_count": queue_info["counts"].get("NEXT", 0),
        "blocked_count": queue_info["counts"].get("BLOCKED", 0),
        "files": list_brain_files(root),
        "content": {
            "state.md": state_text,
            "queue.md": queue_text,
            "decisions.md": decisions_text,
            "architecture.md": architecture_text,
            "changelog.md": changelog_text,
        },
        "queue": queue_info,
    }


def _brain_last_updated(project_path: str) -> Optional[str]:
    root = Path(_project_brain_dir(project_path))
    state = root / "state.md"
    if not state.exists():
        return None
    try:
        return datetime.fromtimestamp(state.stat().st_mtime, tz=timezone.utc).isoformat().replace("+00:00", "Z")
    except Exception:
        return None


def _extract_state_summary(state_text: str) -> str:
    current_objective = ""
    current_status = ""
    next_milestone = ""
    for line in (state_text or "").splitlines():
        if line.lower().startswith("current objective:"):
            current_objective = line.split(":", 1)[1].strip()
        elif line.lower().startswith("current status:"):
            current_status = line.split(":", 1)[1].strip()
        elif line.lower().startswith("next milestone:"):
            next_milestone = line.split(":", 1)[1].strip()
    pieces = [p for p in [current_objective, current_status, next_milestone] if p]
    return " | ".join(pieces)


def update_project_brain_summary(project: Dict[str, Any]) -> Dict[str, Any]:
    project.update(_refresh_project_brain_summary(project))
    project["updated_at"] = _now_iso()
    _persist_project(project)
    return project


def _refresh_project_brain_summary(project: Dict[str, Any]) -> Dict[str, Any]:
    brain = load_brain_snapshot(project["path"])
    return {
        "brain": {
            "exists": brain["exists"],
            "last_updated_at": brain["last_updated_at"],
            "state_summary": brain["state_summary"],
            "queue_count": brain["queue_count"],
            "blocked_count": brain["blocked_count"],
        },
    }


def detect_project(path: str, *, name: Optional[str] = None, preferred_mode: str = "hobby") -> Dict[str, Any]:
    project = register_project(path, name=name, preferred_mode=preferred_mode)
    return update_project_brain_summary(project)


def get_registry_snapshot() -> Dict[str, Any]:
    data = _load_registry()
    projects = []
    for proj in data["projects"]:
        fresh = dict(proj)
        fresh.update(_refresh_project_brain_summary(fresh))
        projects.append(fresh)
    data["projects"] = projects
    return data


def _append_to_changelog(project_path: str, entry: str) -> str:
    root = _normalize_path(project_path)
    existing = read_brain_file(root, "changelog.md")
    if not existing.strip():
        existing = "# Changelog\n"
    if not existing.endswith("\n"):
        existing += "\n"
    updated = existing.rstrip() + "\n\n" + entry.strip() + "\n"
    write_brain_file(root, "changelog.md", updated)
    return updated


def _task_validation_text(task: Optional[Dict[str, Any]]) -> str:
    if not task:
        return ""
    return (task.get("validation") or "").strip()


def analyze_project(
    project: Dict[str, Any],
    *,
    mode: str = "hobby",
    profile: str = "architect",
) -> Dict[str, Any]:
    path = project["path"]
    run = create_execution_run(project, action="analyze", profile=profile, mode=mode, executor="Analyze")
    evidence = []
    run = update_execution_run(run["id"], status="running")
    if _is_git_repo(path):
        evidence.append(_run_command(["git", "-C", path, "status", "--short", "--branch"], cwd=path))
        evidence.append(_run_command(["git", "-C", path, "rev-parse", "--abbrev-ref", "HEAD"], cwd=path))
        evidence.append(_run_command([sys.executable, "-c", "import platform; print(platform.python_version())"], cwd=path))
    else:
        evidence.append({
            "command": "git status --short --branch",
            "cwd": path,
            "exit_code": 1,
            "stdout": "",
            "stderr": "Not a git repository",
        })

    sample_files: List[str] = []
    for root, dirs, files in os.walk(path):
        dirs[:] = [d for d in dirs if d not in {".git", ".brain", "node_modules", "__pycache__"}]
        rel_root = os.path.relpath(root, path)
        for fname in sorted(files):
            rel = fname if rel_root == "." else os.path.normpath(os.path.join(rel_root, fname))
            sample_files.append(rel.replace("\\", "/"))
            if len(sample_files) >= 200:
                break
        if len(sample_files) >= 200:
            break

    brain = load_brain_snapshot(path)
    existing_state = brain["content"].get("state.md", "") or ""
    current_objective = ""
    current_status = ""
    next_milestone = ""
    risks = []
    for line in existing_state.splitlines():
        lower = line.lower().strip()
        if lower.startswith("current objective:"):
            current_objective = line.split(":", 1)[1].strip()
        elif lower.startswith("current status:"):
            current_status = line.split(":", 1)[1].strip()
        elif lower.startswith("next milestone:"):
            next_milestone = line.split(":", 1)[1].strip()
        elif lower.startswith("risks:"):
            risk_text = line.split(":", 1)[1].strip()
            if risk_text:
                risks.append(risk_text)
    summary = [
        "# Project State",
        "",
        f"Last updated: {_now_iso()}",
        f"Current objective: {current_objective or 'Review the repository and choose the next task.'}",
        f"Current status: {current_status or 'Analysis completed from cockpit.'}",
        f"Next milestone: {next_milestone or 'Review queue and choose the next task.'}",
        f"Risks: {', '.join(risks) if risks else ('No .brain/ detected' if not brain['exists'] else 'None recorded yet')}",
    ]
    state_text = "\n".join(summary).replace("  ", " ").strip() + "\n"
    write_brain_file(path, "state.md", state_text)
    architecture_text = "\n".join([
        "# Architecture",
        "",
        "## Repository Snapshot",
        "",
        f"- Project root: {path}",
        f"- Git repo: {'yes' if _is_git_repo(path) else 'no'}",
        f"- Sample files: {', '.join(sample_files[:40])}",
    ]) + "\n"
    write_brain_file(path, "architecture.md", architecture_text)
    project["last_validation"] = {
        "status": "passed" if _is_git_repo(path) else "unknown",
        "command": "git status --short --branch" if _is_git_repo(path) else "n/a",
        "at": _now_iso(),
    }
    project["brain"] = summarize_brain(path)
    project["brain"]["exists"] = True
    project["brain"]["last_updated_at"] = _now_iso()
    project["brain"]["state_summary"] = "Analysis complete"
    _append_to_changelog(path, f"- {_now_iso()} Analyze: updated state.md and architecture.md")
    evidence.append({
        "command": f"sample files ({len(sample_files)})",
        "cwd": path,
        "exit_code": 0,
        "stdout": "\n".join(sample_files[:80]),
        "stderr": "",
    })
    run = update_execution_run(
        run["id"],
        status="completed",
        summary="Analysis completed and Brain refreshed.",
        evidence=evidence,
        validation={
            "command": "git status --short --branch" if _is_git_repo(path) else "n/a",
            "exit_code": 0 if _is_git_repo(path) else 1,
            "stdout": evidence[0].get("stdout", "") if evidence else "",
            "stderr": evidence[0].get("stderr", "") if evidence else "",
        },
        project_id=project["id"],
        task_id="",
        handoff_path="",
        review_path="",
    )
    _persist_project(project)
    return {
        "project": project,
        "evidence": evidence,
        "sample_files": sample_files,
        "updated_files": ["state.md", "architecture.md", "changelog.md"],
        "run": run,
    }


def summarize_brain(project_path: str) -> Dict[str, Any]:
    snapshot = load_brain_snapshot(project_path)
    return {
        "exists": snapshot["exists"],
        "last_updated_at": snapshot["last_updated_at"],
        "state_summary": snapshot["state_summary"],
        "queue_count": snapshot["queue_count"],
        "blocked_count": snapshot["blocked_count"],
    }


def update_brain_file(project: Dict[str, Any], name: str, content: str) -> Dict[str, Any]:
    path = write_brain_file(project["path"], name, content)
    project["brain"] = summarize_brain(project["path"])
    project["updated_at"] = _now_iso()
    _persist_project(project)
    return {
        "path": path,
        "project": project,
        "brain": load_brain_snapshot(project["path"]),
    }


def get_brain_file(project: Dict[str, Any], name: str) -> Dict[str, Any]:
    content = read_brain_file(project["path"], name)
    return {
        "name": name,
        "content": content,
        "path": str(_brain_file_path(project["path"], name)),
    }


def move_queue_task(project: Dict[str, Any], task_id: str, target_section: str) -> Tuple[str, Optional[Dict[str, Any]]]:
    queue_text = read_brain_file(project["path"], "queue.md")
    if not queue_text.strip():
        return queue_text, None
    info = summarize_queue(queue_text)
    sections = info["sections"]
    source = None
    block = None
    for sec_name, blocks in sections.items():
        for idx, candidate in enumerate(blocks):
            if candidate and candidate[0].lstrip().startswith(f"- [") and task_id in candidate[0]:
                source = sec_name
                block = blocks.pop(idx)
                break
        if block:
            break
    if not block or not source:
        return queue_text, None
    sections.setdefault(target_section, []).append(block)
    rendered = _render_queue(sections)
    write_brain_file(project["path"], "queue.md", rendered)
    project["brain"] = summarize_brain(project["path"])
    project["updated_at"] = _now_iso()
    _persist_project(project)
    task_summary = summarize_queue(rendered)
    task = next((t for t in task_summary["tasks"] if t["id"] == task_id), None)
    return rendered, task


def create_handoff(project: Dict[str, Any], task: Dict[str, Any], *, mode: str = "hobby") -> Dict[str, Any]:
    handoff_name = f"{task['id']}-handoff.md"
    content = "\n".join([
        f"# Handoff {task['id']}",
        "",
        "## Task",
        task.get("title", ""),
        "",
        "## Context",
        f"- Project: {project.get('name')}",
        f"- Path: {project.get('path')}",
        f"- Mode: {mode}",
        "",
        "## Relevant files",
        "",
        "## Minimal change",
        "",
        "## Validation",
        task.get("validation", ""),
        "",
        "## Acceptance criteria",
        "",
        "## Do not",
        "",
    ]) + "\n"
    write_brain_file(project["path"], f"handoffs/{handoff_name}", content)
    project["brain"] = summarize_brain(project["path"])
    project["updated_at"] = _now_iso()
    _persist_project(project)
    return {
        "handoff_file": f"handoffs/{handoff_name}",
        "content": content,
    }


def create_review(
    project: Dict[str, Any],
    task_id: str,
    *,
    validation: Optional[Dict[str, Any]] = None,
    recommendation: Optional[str] = None,
) -> Dict[str, Any]:
    diff_stat = _run_command(["git", "-C", project["path"], "diff", "--stat"], cwd=project["path"], timeout=10)
    review_name = f"{task_id}-review.md"
    if recommendation is None:
        recommendation = "Revise"
        if diff_stat.get("exit_code") == 0 and not (diff_stat.get("stdout") or "").strip():
            recommendation = "Accept"
    content = "\n".join([
        f"# Review {task_id}",
        "",
        "## Summary",
        "Cockpit review generated from the current project snapshot.",
        "",
        "## Files changed",
        diff_stat.get("stdout", "").strip() or "No diff stat available.",
        "",
        "## Validation evidence",
        json.dumps(validation or {}, indent=2),
        "",
        "## Risks",
        "Review should be replaced by an agent-authored review once execution is wired in.",
        "",
        f"## Recommendation",
        recommendation,
        "",
    ])
    write_brain_file(project["path"], f"reviews/{review_name}", content)
    project["brain"] = summarize_brain(project["path"])
    project["updated_at"] = _now_iso()
    _persist_project(project)
    return {
        "review_file": f"reviews/{review_name}",
        "content": content,
        "recommendation": recommendation,
        "evidence": diff_stat,
    }


def _run_workspace_probe(run: Dict[str, Any]) -> Dict[str, Any]:
    probe = _run_command(
        [sys.executable, "-c", "import os; print('RUN_NEXT_OK'); print(os.getcwd())"],
        cwd=run["workspace_path"],
        timeout=15,
    )
    probe["tool"] = "workspace-probe"
    return probe


def _smoke_runner_create_file(run: Dict[str, Any]) -> Dict[str, Any]:
    hello = Path(run["workspace_path"]) / "hello.txt"
    hello.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(str(hello), "hello from smoke runner\n")
    return {
        "tool": "smoke-runner",
        "command": "write hello.txt",
        "cwd": run["workspace_path"],
        "exit_code": 0,
        "stdout": str(hello),
        "stderr": "",
    }


def run_next_project(
    project: Dict[str, Any],
    task: Dict[str, Any],
    *,
    mode: str = "hobby",
    profile: str = "developer_hobby",
    executor: str = "Smoke Runner",
) -> Dict[str, Any]:
    run = create_execution_run(project, action="run_next", profile=profile, mode=mode, executor=executor, task=task)
    run = update_execution_run(run["id"], status="running")
    rendered, moved_task = move_queue_task(project, task["id"], "DOING")
    if moved_task:
        task = moved_task
    handoff = create_handoff(project, task, mode=mode)
    run = update_execution_run(
        run["id"],
        handoff_path=handoff["handoff_file"],
    )

    evidence = [{
        "tool": "handoff",
        "command": f"create_handoff {handoff['handoff_file']}",
        "cwd": project["path"],
        "exit_code": 0,
        "stdout": handoff["content"][:10_000],
        "stderr": "",
        "handoff_file": handoff["handoff_file"],
    }]
    smoke_file = _smoke_runner_create_file(run)
    evidence.append(smoke_file)
    validation_text = _task_validation_text(task)
    validation_result = {
        "command": "",
        "exit_code": smoke_file.get("exit_code", 1),
        "stdout": smoke_file.get("stdout", ""),
        "stderr": smoke_file.get("stderr", ""),
    }
    status = "ready_for_review" if smoke_file.get("exit_code") == 0 else "validation_failed"
    validation_notes = []
    if smoke_file.get("exit_code") == 0:
        validation_notes.append("Smoke file created in workspace.")

    if validation_text:
        validation_result = _run_shell_command(
            validation_text,
            cwd=project["path"],
            timeout=60,
            env={"ODYSSEUS_WORKSPACE": run["workspace_path"]},
        )
        evidence.append(validation_result)
        if validation_result.get("exit_code") == 0:
            status = "ready_for_review"
            validation_notes.append("Validation script passed.")
        else:
            status = "validation_failed"
            validation_notes.append("Validation script failed.")

    summary = "Smoke Runner completed the demo flow." if status == "ready_for_review" else "Validation failed."
    if validation_text and validation_result.get("exit_code") == 0:
        summary = "Smoke Runner completed the demo flow and validation passed."

    run = update_execution_run(
        run["id"],
        status=status,
        summary=summary,
        validation=validation_result,
        evidence=evidence,
    )

    review = create_review(
        project,
        task.get("id") or "Q000",
        validation=validation_result,
        recommendation="Accept" if status == "ready_for_review" else "Revise",
    )
    run = update_execution_run(
        run["id"],
        review_path=review["review_file"],
        summary=f"{summary} Review: {review['recommendation']}.",
        result=review["content"],
    )

    return {
        "project": project,
        "task": task,
        "queue": rendered,
        "handoff": handoff,
        "mode": mode,
        "profile": profile,
        "executor": executor,
        "run": run,
        "evidence": evidence,
        "status": status,
        "review": review,
        "validation_notes": validation_notes,
    }


def review_project(
    project: Dict[str, Any],
    *,
    run: Optional[Dict[str, Any]] = None,
    mode: str = "hobby",
    profile: str = "reviewer",
    recommendation: Optional[str] = None,
) -> Dict[str, Any]:
    if run is None:
        ready_runs = [item for item in list_execution_runs(project["id"]) if item.get("status") == "ready_for_review"]
        run = ready_runs[0] if ready_runs else None
    if not run:
        raise ValueError("No ready-for-review run found")

    task_id = run.get("task_id") or "Q000"
    validation = run.get("validation") or {}
    review = create_review(project, task_id, validation=validation, recommendation=recommendation)
    review_path = review["review_file"]
    run_status = "completed" if (review.get("recommendation") or "").lower() == "accept" else "ready_for_review"
    run = update_execution_run(
        run["id"],
        status=run_status,
        review_path=review_path,
        summary=f"Review recommendation: {review.get('recommendation')}",
        result=review.get("content", ""),
    )
    if (review.get("recommendation") or "").lower() == "accept" and task_id:
        try:
            move_queue_task(project, task_id, "DONE")
        except Exception:
            pass
    return {
        "project": project,
        "review": review,
        "run": run,
        "mode": mode,
        "profile": profile,
        "status": run_status,
    }
