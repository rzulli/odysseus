# Fork and Upstream Strategy

## Baseline identity

- Baseline folder: `C:\Users\Jabuticaba\Documents\odysseus`
- Baseline branch: `main`
- Baseline commit: `70a71f603c8f2275a57284845b3336a73062609e`
- Baseline worktree: dirty, with pre-existing tracked edits

## Foundation branch

- Intended branch name: `brain/v2-odysseus-foundation-reliability-001`
- Status: not created in this turn because the baseline workspace is dirty and needs reconciliation before a safe fork/worktree split

## Remote strategy

- Current `origin`: `https://github.com/pewdiepie-archdaemon/odysseus.git`
- Current remote classification: upstream official repo
- Desired future layout:
  - `origin` = future Rafael-controlled fork `jabuti-odysseus`
  - `upstream` = official `pewdiepie-archdaemon/odysseus`
- Remote fork setup is pending human authentication/ownership confirmation.

## Upstream import policy

- Preserve the current baseline before introducing a separate foundation workspace.
- Import upstream changes via normal non-force fetch/merge or rebase only after the fork/worktree split is established.
- Do not overwrite the original installation or mutate `main` directly.

## Brain v1 boundary

- Brain v1 was not modified in this turn.
- No Brain v1 migration work was started.

## Status

- `REMOTE_FORK_SETUP_PENDING_HUMAN_AUTH`
- `P1_BLOCKED_BY_UNSAFE_BASELINE_STATE`
