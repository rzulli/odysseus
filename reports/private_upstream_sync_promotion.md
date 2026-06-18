# Private Upstream Sync Promotion

Status: `YELLOW`

## Checkout State

- Root: `C:\Users\Jabuticaba\Documents\odysseus`
- Branch: `feat/project-cockpit-brain`
- HEAD: `d35bd48`
- Worktree: mixed; existing user and generated changes remain outside this audit

## Classification

Scoped promotion files:

- `static/js/projectCockpitComponents.js`
  - Added `runValidationLabel()` and `runValidationDetail()`
  - `runCard()` now shows a friendlier validation label
- `static/js/projectCockpit.js`
  - Evidence modal now shows validation label and validation detail rows
  - Run list now reuses the shared validation label helper
- `tests/test_project_cockpit.py`
  - Kept the demo analyze expectation aligned with the current `not_applicable` contract
- `tests/chatRendererCodexWidget.test.mjs`
  - Rebased the snapshot assertions onto current Codex/chat contracts
- `tests/projectCockpitEvidenceWindow.test.mjs`
  - Rebased the evidence-window assertions onto current cockpit and validation contracts
- `tests/conftest.py`
  - Removed SQLAlchemy from the optional stub/probe list so the real installed package is used unconditionally
- `conftest.py`
  - Switched pytest temp root to workspace-local `.pytest-tmp/pytest-<pid>` by default

Explicitly excluded unrelated tracked changes:

- The large set of modified application, route, source, and documentation files currently shown by `git status`
- The existing dirty files in `static/js/components`, `routes`, `src`, `docs`, `tests`, `app.py`, `README.md`, `Dockerfile`, and the deployment files

Generated/transient files intentionally excluded:

- `.playwright-cli/*`
- `.pytest-base/*`
- `.pytest-tmp/*`
- `test-results/*`
- `codex_uvicorn.err.txt`
- `codex_uvicorn.out.txt`
- `static/__dev_probe.txt`
- `.inbox/*`

## Changes Made

- `static/js/projectCockpitComponents.js`
  - Added `runValidationLabel()` and `runValidationDetail()`
  - `runCard()` now shows a friendlier validation label
- `static/js/projectCockpit.js`
  - Evidence modal now shows validation label and validation detail rows
  - Run list now reuses the shared validation label helper
- `tests/test_project_cockpit.py`
  - Kept the demo analyze expectation aligned with the current `not_applicable` contract
- `tests/chatRendererCodexWidget.test.mjs`
  - Rebased the snapshot assertions onto current Codex/chat contracts
- `tests/projectCockpitEvidenceWindow.test.mjs`
  - Rebased the evidence-window assertions onto current cockpit and validation contracts
- `tests/conftest.py`
  - Removed SQLAlchemy from the optional stub/probe list so the real installed package is used unconditionally
- `conftest.py`
  - Switched pytest temp root to workspace-local `.pytest-tmp/pytest-<pid>` by default

## Validation

Passed:

- `python -m pytest --collect-only tests/test_project_cockpit.py -q`
- `python -m pytest -q tests/test_project_cockpit.py`
- `python -m compileall -q src routes`
- `node --check static/js/chatRenderer.js`
- `node --check static/js/projectCockpit.js`
- `node --test tests/chatRendererCodexWidget.test.mjs tests/projectCockpitEvidenceWindow.test.mjs tests/projectCockpitBrain.test.mjs`

## Diagnostic Evidence

- Stack dump file: `C:\tmp\pytest-collect-stack.log`
- Stack dump file: `C:\tmp\pytest-analyze-stack.log`

Observed top of stack:

- `tests/conftest.py:12` in `_has_module()`
- `importlib.util.find_spec("sqlalchemy")`
- `sqlalchemy.util.compat -> sqlalchemy.util._has_cy -> sqlalchemy.__init__`
- `platform.machine() -> platform.uname() -> platform._wmi_query`

Interpretation:

- The hang occurs during pytest initial conftest import, before test collection finishes.
- The immediate trigger is the test harness probing `sqlalchemy` availability via `find_spec()`.
- On this Windows environment, that probe descends into SQLAlchemy import paths that call WMI-based platform detection.
- The resulting blocker is best classified as a `test harness` issue with a Windows-specific `environment` interaction.

Follow-up blocker that surfaced after the SQLAlchemy probe was removed:

- `conftest.py:pytest_configure()` wrote temp files to `C:\tmp\odysseus-pytest-*`
- That path raised `PermissionError` in this environment when pytest tried to create `tmp_path`
- The fix was to move pytest temp state into the workspace-local `.pytest-tmp/pytest-<pid>` tree

Harness remediation applied:

- `tests/conftest.py`
  - Removed SQLAlchemy from the optional stub/probe list so the real installed package is used unconditionally
- `conftest.py`
  - Switched pytest temp root to workspace-local `.pytest-tmp/pytest-<pid>` by default
- `tests/test_project_cockpit.py`
  - Restored `test_analyze_demo_project_uses_informational_validation` to the current `not_applicable` contract

Minimal reproduction:

- `python -m pytest --collect-only tests/test_project_cockpit.py -q`
- `python -m pytest -vv --setup-show tests/test_project_cockpit.py::test_analyze_creates_run_and_updates_brain`

Root-cause classification:

- `test harness`

Smallest safe remediation proposal:

- Change `tests/conftest.py` so SQLAlchemy presence is not determined with `importlib.util.find_spec("sqlalchemy")`.
- Prefer a non-importing probe, or skip the SQLAlchemy stub decision entirely on Windows when the real package is already installed.
- Do not change production startup behavior; this is a test-harness-only fix.
- Keep pytest temp roots inside the workspace to avoid inherited ACL problems from `C:\tmp`.

UI contract check:

- The cockpit/UI contract changes themselves appear independently sound.
- Node contract tests passed after rebasing the stale snapshots, and the new validation label/detail behavior is internally consistent.

## Notes

- The current cockpit contract now exposes validation state in the run list and evidence modal, while the demo analyze test remains aligned with the current `not_applicable` behavior.
- No git promotion was performed.
- No push was performed.
- Current suite state is clean, but promotion was intentionally not executed in this turn.

## Decision

Do not promote yet. The diagnostics are complete and the cockpit suite now passes, but promotion was intentionally deferred per instruction.
