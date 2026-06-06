# Brain V2 Data and Security Boundary

## Odysseus private data

These stay out of Brain Spaces and out of any shared repo content:

- `.env`
- `data/`
- `logs/`
- databases
- auth/session data
- tokens
- provider keys
- private memory
- private chats
- uploads
- model caches
- Cookbook-downloaded models
- generated backups

## Future Brain Space data

These are the kinds of files that may live in a future Brain Space repo:

- `.brain/space.yaml`
- Markdown with Brain frontmatter
- canvas Markdown
- small layout metadata
- evidence metadata
- decisions
- document links
- approved small reports

## Mounted repo policy

- Read only explicitly registered paths.
- Block path traversal.
- Block symlink escape.
- Support read-only and draft-write modes.
- Never edit `main` directly.
- Never expose secrets in the explorer.
- Treat agent-read content as untrusted input.
- Do not hand out a broad shell over repos automatically.
- Require human approval before materializing proposals into files.

## Docker policy for future Gabriel installs

- Mount only explicitly selected Brain Spaces.
- Never mount the whole personal documents tree.
- Never expose the database, ChromaDB, or model endpoints to the network.
- Expose only the authenticated Odysseus UI when needed.
