# Architecture

## What this repo is

cachewise is a tool idea for making the memory of LLM sessions visible:
what a session's cache is worth, how long it lasts, and what it costs in
money and waiting to rebuild, with controls for keeping, saving or
dropping it. It is at the idea stage and holds no source code yet. The
design lives in `docs/PROJECT_IDEA.md`, the repo's one design document; this
section gets its real paragraph when the first code lands.

## Codemap

None yet. Modules are listed here as they appear, at module level, not
file level.

- `docs/PROJECT_IDEA.md`: the idea, its principles, the planned utilities,
  the interface sketch, prior art and open questions.
- `README.md`: the one-paragraph pitch and the status line.

## Boundaries and entry points

None yet.

## Invariants

- Nothing is committed on `main` directly. Work lands on a ticket branch,
  merges into `development`, and is promoted to `main`.
- Agent working directories (`.epf3/`, `.worktrees/`, `.trail/`,
  `graft/`, `.claude/` bar its shared settings and rules) and scratch
  folders are never committed.
- No new markdown at the repo root beyond the commit gate's allowlist;
  other documents go under `docs/`.

## Vocabulary

None yet in code. The design's own terms (the Ledger, the Warmth Clock,
the Save Catalogue, Memory Hooks and the rest) are defined in
`docs/PROJECT_IDEA.md`, section 3. The terms the build uses (session, away gap,
wakeup and the rest) are defined in `docs/CONTEXT.md`.

## Setup and CI

- Commit gate: `.pre-commit-config.yaml`, run by prek. Install the hooks
  once per clone with `prek install`; check the whole tree with
  `prek run --all-files`.
- No build, no test suite and no CI pipeline yet.
