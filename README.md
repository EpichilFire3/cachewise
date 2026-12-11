# cachewise

A local tool that makes the memory of your LLM sessions visible: what it is worth, how long it lasts, and what it costs in money and waiting to rebuild. It reads your Claude Code transcripts, prices every request from a dated price file, and shows the result in a browser dashboard.

Built:

- the history dashboard: sessions, their requests, cache timelines and away gaps;
- the replay: every session re-priced under each keep-warm policy;
- the live view: one card per live session with its cache countdown and a recommendation;
- the notify hook: a hook snippet and a notification when a session's cache is about to expire.

## Run it

```
npm ci            # install
npm start         # build the interface and serve everything on one port
npm run dev       # the same server, with reload on change
npm test          # run the suite
```

The tool serves on 127.0.0.1, port 4178 by default (`CACHEWISE_PORT` changes the port). Open `http://127.0.0.1:4178`.

## What it touches

It only reads the Claude Code log folder (`~/.claude/projects` by default) and writes only in its own home folder (`~/.cachewise` by default): the parse cache, the settings file and the hook log. It never writes under the Claude Code configuration folder.

## Design

Start with `docs/PROJECT_IDEA.md`, and `docs/ARCHITECTURE.md` for the layout of the code. Note that the name also matches a 2026 research paper called CacheWise, which is a different thing (see section 10 of `docs/PROJECT_IDEA.md`).
