# Messages Service

Purpose: read iMessage/SMS data from the Mac mini and make it available for search, analytics, check-ins, people context, and history extraction.

First build:

- read `~/Library/Messages/chat.db`
- normalize messages into D1 records
- use R2 for larger message-related blobs/artifacts if needed
- resolve contacts from AddressBook plus persisted aliases
- expose sanitized status to the portal
- never mutate Messages

Current first step:

```sh
python3 ~/.eidos/services/messages/export_messages.py
```

Default output:

- POST normalized message data to the Eidos Cloudflare Worker.
- Worker writes current rolling-window message rows to D1.

Deep/manual ingest options:

```sh
python3 ~/.eidos/services/messages/export_messages.py --days 0 --recent-limit 0 --conversation-limit 0
```

This intentionally pushes all available local Messages history into the D1 cache. The normal scheduled ingest should stay compact unless Andrew asks for a deeper cache.

Optional debug outputs:

- `--out /path/to/messages.json`
- `--summary-out /path/to/messages-status.json`

JSON files are temporary debug/proof-of-access exports only. The intended durable storage is D1/R2.

Real contact overrides live at `~/.eidos/data/messages/contact-overrides.txt` and should not be committed.

On-demand message jobs:

```sh
python3 ~/.eidos/services/messages/process_summary_jobs.py
python3 ~/.eidos/services/messages/process_summary_jobs.py --daemon --wait-timeout 300
```

The portal queues ingest and summary requests in D1. The Mac mini subscribes to
`/api/messages/jobs/connect` over an authenticated hibernating WebSocket, then
drains queued jobs. New jobs wake it immediately. All waiting/keepalive/retry
timers run locally, not inside the Durable Object. Startup, reconnection and a
300-second fallback recheck D1 so dropped notifications cannot strand jobs.
Summary jobs extract the requested conversation window from local `chat.db`, run
`codex exec`, and write the completed summary back to D1. Install the isolated
WebSocket dependency and updated LaunchAgent as described in `docs/web-chat.md`.

Agent retrieval:

```sh
python3 ~/.eidos/services/messages/message_context.py --person "Lylia" --limit 25
python3 ~/.eidos/services/messages/message_context.py --person "Lylia" --all
python3 ~/.eidos/services/messages/message_context.py --person "Lylia" --since 2025-01-01 --until 2025-03-01 --order asc
python3 ~/.eidos/services/messages/message_context.py --list
```

This reads from D1 and returns compact conversation analytics, the latest completed summary, and cached messages. The default is 25 recent messages; use `--limit N`, `--all`, `--since`, `--until`, `--offset`, and `--order` intentionally when Andrew explicitly asks to pull more or older context into the agent.

Known hard parts:

- phone/email/handle/group-chat identity resolution
- attributedBody text extraction
- attachment handling
- spam/verification-code filtering
- sync freshness

Contact names edited in the portal are stored in `message_contact_names`, separate
from imported names. A sync preserves them; “Use imported name” removes the
portal override. Apply `apps/api/message_contact_names.sql` before deploying
this version of the Worker. It is an additive, idempotent migration.

Set `EIDOS_SUMMARY_CODEX_BINARY` in the mini's `.eidos/.env` to the Codex
executable verified with `EIDOS_SUMMARY_MODEL`, then restart
`ai.eidos.message-summaries` after changing either setting. The summary service
falls back to the shared `CODEX_BINARY` when no summary-specific binary is set.
GPT-6.2 Sol was verified on the mini with Codex CLI 0.171.0. CLI 0.159.3
rejected that model on the same ChatGPT account.

Summaries run only after an explicit request. The portal reads existing status
when opening a tab, shows the selected summary window, and lets the user retry a
job interrupted for more than 15 minutes. The worker uses `gpt-6-luna` by default;
`EIDOS_SUMMARY_MODEL` or `--codex-model` can override it with a model available to
the mini's Codex account. Empty time windows fail instead of silently expanding
the requested dates. Job error records must not contain captured transcripts.
