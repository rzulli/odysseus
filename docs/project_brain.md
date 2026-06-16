# Project Brain

Each authorized project can carry a versioned `.brain/` directory at the
repository root.

## Layout

```text
.brain/
  state.md
  queue.md
  decisions.md
  architecture.md
  changelog.md
  handoffs/
  reviews/
```

## Files

- `state.md` records the current objective, status, next milestone, and risks.
- `queue.md` stores the project queue with `NEXT`, `DOING`, `DONE`, and `BLOCKED`.
- `decisions.md` captures durable project decisions.
- `architecture.md` holds the structural snapshot and design notes.
- `changelog.md` tracks Brain-visible project changes.
- `handoffs/` stores handoff notes generated for developers.
- `reviews/` stores review notes and recommendations.
- Execution runs are stored separately and can be inspected from the Project
  Cockpit run history.

## Rules

- `.brain/` is human-readable and versionable.
- Project Cockpit only reads/writes inside `.brain/`.
- Path traversal outside `.brain/` is rejected.
- `Analyze` updates state and architecture notes.
- `Run Next` creates a handoff and advances the selected queue item.
- `Review` writes a review file under `.brain/reviews/`.
- Queue structure is preserved when items move between sections.
- Brain changes prefer append-style updates when possible, especially for
  changelog and review artifacts.
- Demo Project keeps a simple `Q001` task plus a workspace validation script
  so the cockpit can be evaluated without a model backend.

## Bootstrap templates

If `.brain/` is missing, the bootstrap action creates minimal templates for
the standard files so the project can start from a consistent baseline.
