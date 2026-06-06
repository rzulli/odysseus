# Jabuti Module V0 Charter

## Product

Brain v2 will be implemented as the Jabuti module in the Odysseus fork.
The module will operate on Git-backed Brain Spaces.
Odysseus remains responsible for chat, agents, memory, documents, models, auth, and the local runtime.

## First authorized slice

1. `.brain/` minimum protocol
2. Jabuti CLI: `init`, `status`, `doctor`
3. `brain-enable` for one real repo, preferably `jabuti-forest`
4. No Jabuti UI yet unless a later queue explicitly allows it

## Out of scope for this slice

- Canvas React Flow
- Smart Mentions
- Card Proposal Workflow
- Git Lens visualizations
- File Explorer in Odysseus
- Markdown editor for repos
- P2P
- custom sync
- Brain v1 migration

## Future gates

- `G1_BRAIN_SPACE_PROTOCOL_AND_CLI_GREEN`
- `G2_JABUTI_SPACE_BROWSER_READ_ONLY_GREEN`
- `G3_DRAFT_EDITING_AND_GIT_LENS_GREEN`
- `G4_REACT_FLOW_MARKDOWN_CANVAS_GREEN`
- `G5_CHAT_TO_CARD_PROPOSAL_GREEN`
- `G6_TWO_PERSON_DOCKER_WORKFLOW_GREEN`
