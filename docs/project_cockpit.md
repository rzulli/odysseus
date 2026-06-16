# Project Cockpit

Project Cockpit is the project-first entry point for Odysseus.

It lets you:

- authorize a local repository;
- inspect the repo's `.brain/` files;
- bootstrap the Brain when it does not exist;
- review safe analysis evidence;
- generate handoff and review artifacts tied to queue items.

## API

- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/{id}`
- `POST /api/projects/{id}/bootstrap-brain`
- `GET /api/projects/{id}/brain`
- `GET /api/projects/{id}/brain/file?name=state.md`
- `PUT /api/projects/{id}/brain/file?name=state.md`
- `POST /api/projects/{id}/analyze`
- `POST /api/projects/{id}/run-next`
- `POST /api/projects/{id}/review`
- `GET /api/projects/{id}/runs`
- `GET /api/projects/{id}/runs/{run_id}`
- `POST /api/projects/demo-project`
- `GET /api/agent-profiles`

## UI

The cockpit opens from the Projects button in the rail or sidebar.
It shows:

- the authorized project list;
- the selected project's path and validation state;
- Brain tabs for `state.md`, `queue.md`, `decisions.md`, `architecture.md`, and `changelog.md`;
- evidence blocks returned by backend actions.
- latest execution runs with status, action, profile, mode, and evidence links.
- demo project creation and smoke-runner evaluation flow.

## Current behavior

The current implementation persists execution runs in JSON, performs safe repo
inspection and Brain file operations, and records real subprocess evidence for
Analyze / Run Next / Review.

Run Next uses a vertical minimum executor: it creates a handoff, executes a
real command in a dedicated workspace, records validation evidence, and marks
the run ready for review when validation succeeds.

The demo project uses the explicit `Smoke Runner` executor so the UI can be
tested without model integration.

Professional mode is only available when the OpenAI/Codex configuration is
present; otherwise the API returns a clear error.
