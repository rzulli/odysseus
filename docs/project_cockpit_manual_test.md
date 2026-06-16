# Project Cockpit Manual Test Checklist

Use this checklist to evaluate the Project Cockpit UI/UX without depending on
Qwen/Codex integration.

## Setup

- [ ] Open the Project Cockpit from the Projects button in the rail or sidebar.
- [ ] Confirm the header shows the selected project, Brain area, latest runs, and evidence panel.

## Demo Project

- [ ] Click `Create Demo Project`.
- [ ] Confirm a project named `Cockpit Demo` appears.
- [ ] Confirm the project path is `data/demo_projects/cockpit-demo/`.
- [ ] Open the Brain and confirm `state.md`, `queue.md`, `decisions.md`, `architecture.md`, and `changelog.md` are present.

## Analyze

- [ ] Click `Analyze`.
- [ ] Confirm a new run appears in `Latest Runs`.
- [ ] Confirm the run shows an executor label and a completed status.
- [ ] Open `Evidence` for the run and confirm the command output is real.
- [ ] Check that `state.md` and `architecture.md` were refreshed.

## Run Next

- [ ] Click `Run Next (Smoke Runner)`.
- [ ] Confirm a handoff file appears under `.brain/handoffs/`.
- [ ] Confirm `Executor: Smoke Runner` is visible in the run details.
- [ ] Confirm the workspace run created `hello.txt`.
- [ ] Open `Evidence` and confirm the smoke-runner command output is visible.
- [ ] Confirm the validation command ran and reported success.

## Review

- [ ] Click `Open Review` on the most recent run.
- [ ] Confirm the review content is visible.
- [ ] Confirm a review file exists under `.brain/reviews/`.
- [ ] Confirm the run history reflects the review path.

## Brain + Changelog

- [ ] Open `changelog.md` and confirm demo/setup or analyze entries are present.
- [ ] Confirm Brain file tabs preserve `.brain/` structure.
- [ ] Confirm queue formatting stays intact after Run Next.

## UX Notes

- [ ] The Demo Project flow is understandable without reading code.
- [ ] The Smoke Runner label is clearly visible and not confused with a real model.
- [ ] Evidence is readable enough to explain what happened.
- [ ] Latest Runs makes it easy to inspect recent actions.
