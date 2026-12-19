## Agent workflow

This repo uses the epf3 skills. Install them once per clone: clone epf3-skills
next to this repo and run `python3 skills/setup-skills/setup.py` there. The session brief
lists the lanes; start work through them.

- Codebase map: docs/ARCHITECTURE.md (committed) and .epf3/recon/index.md (derived). Ask Explore where
  things live; it reads the map first.
- Recurring bug classes and what prevents them: docs/MISTAKES.md. Read the entries whose Where matches the files you are changing.
- Integration branch: development. Only main is protected: nothing is committed on main directly.
- Preview command: npx vite build && npx tsx src/server/main.ts --demo --port 4179, then http://127.0.0.1:4179/
- When compacting, keep the run's slug, its ledger paths and the pending question; the ledgers hold the rest.
<!-- Optional. Uncomment and fill in only when the repo needs them:
- Wide-run command: <the command a stage runs as the wide run; without this line the full command is the wide run>
- Always-run tests: <tests that read source or data as text, kept by hand, one path or id per entry>
-->
