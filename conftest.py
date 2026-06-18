"""Test-time environment normalization for workspace-local temp paths."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest

os.environ.setdefault(
    "ODYSSEUS_DATA_DIR",
    str(Path(tempfile.gettempdir()) / "odysseus-data" / f"pytest-{os.getpid()}"),
)
os.environ.setdefault(
    "ODYSSEUS_PYTEST_TMP",
    str(Path(tempfile.gettempdir()) / "odysseus-pytest" / f"pytest-{os.getpid()}"),
)

import src.project_registry as project_registry


def pytest_configure() -> None:
    temp_root = Path(
        os.environ.get(
            "ODYSSEUS_PYTEST_TMP",
            str(Path(__file__).resolve().parent / ".pytest-tmp" / f"pytest-{os.getpid()}"),
        )
    )
    temp_root.mkdir(parents=True, exist_ok=True)
    temp_str = str(temp_root)
    os.environ["TMPDIR"] = temp_str
    os.environ["TEMP"] = temp_str
    os.environ["TMP"] = temp_str
    tempfile.tempdir = temp_str


@pytest.fixture(autouse=True)
def _sandbox_temp_workspaces_are_not_git(monkeypatch):
    temp_root = Path(tempfile.gettempdir()).resolve()
    original_is_git_repo = project_registry._is_git_repo

    def _wrapped_is_git_repo(path: str) -> bool:
        candidate = Path(path).expanduser().resolve()
        if temp_root in candidate.parents or candidate == temp_root:
            if not (candidate / ".git").exists():
                return False
        return original_is_git_repo(path)

    monkeypatch.setattr(project_registry, "_is_git_repo", _wrapped_is_git_repo)


@pytest.fixture()
def temp_registry(tmp_path, monkeypatch):
    monkeypatch.setattr(project_registry, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(project_registry, "REGISTRY_FILE", str(tmp_path / "project_registry.json"))
    monkeypatch.setattr(project_registry, "RUNS_FILE", str(tmp_path / "project_runs.json"))
    return tmp_path
