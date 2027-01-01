# Controller

A unified Remix app: marketing site + an AI-agent **Console** (chat, code, deep
research, browser, subagents, connected apps, schedules, artifacts) backed by an
in-process agent pipeline persisted in Postgres.

Single codebase — Remix 3.5 pages and JSON API routes in `app/actions/`,
Postgres via `pg`, Better Auth for accounts, Composio for third-party app
connections, Modal for sandboxes.

## Quickstart

```bash
npm install
cp .env.example .env   # fill in required vars (see AGENTS.md → Env vars)
npm run dev            # http://localhost:5173
```

Requires Node >= 24.3 and a Postgres database.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on :5173 (watch mode) |
| `npm start` | Production server (`PORT`, default 5173) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Remix server tests + node tests |

## What's inside

- **Console** (`/?console=1`) — chat with the agent: multi-turn tool loop,
  parallel read-only batches, subagent delegation, live SSE progress,
  file attachments, scheduled ("cowork") runs, workspace search.
- **Tools** — Discord actions, `sandbox_exec`/`sandbox_browse`/`sandbox_research`
  (Modal sandboxes), web search (Exa/Parallel), `composio_*` for Gmail,
  GitHub, Calendar, Slack, Notion, and more.
- **Plans** — trial (30 days, full access), free (core tools, daily caps),
  operator. Per-plan tool gating is enforced in the runner, not just the UI.
- **Durability** — runs resume after restarts (`resumeRuns`), live progress is
  mirrored to `goal_kv` so SSE survives reconnects, failures are classified
  and logged per-user in Settings → Recent errors.

## Docs

- [`AGENTS.md`](AGENTS.md) — architecture, invariants, env vars, security rules
  (read before changing agent/runner/connector code)
- [`DEPLOYMENT.md`](DEPLOYMENT.md) — deploy notes
- `tests/` — server + node test suites
