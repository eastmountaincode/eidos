# Separate chats

The header contains a chat chooser and **New chat**. Names come from the first
message and can be edited with **Rename chat** in the chooser. The original
conversation stays at `main`, shown as Main chat; no turns are moved or deleted.

Each chat has a stable URL (`/?chat=chat-UUID`), paged persistent history,
independent hosted session continuation and recent local context. The model can
change within a chat. The browser remembers unsent drafts, uploaded draft file
references, delivery recovery envelopes and model preferences per conversation.
On another browser, the last sent turn supplies the initial model preference.
Only completed upload references survive navigation; in-progress uploads are
cancelled when their chat is unmounted and need reattaching.

The picker uses plain API / hosted and Local groups. Additional local captions
and decorative dot separators have been removed. Reply attribution remains the
model name. This release does not add local tool execution, file ingestion,
cloud fallback, scheduling, or a new harness, and does not change local limits.

## Rollout

1. Run `npm run build`, root chat/settings/Markdown tests, and `npm test` in
   `apps/api`. Run `node --import tsx scripts/verify-multiple-chats.mjs` for the
   complete browser → authenticated proxy → Worker → isolated D1 → queue flow
   in Chromium and mobile WebKit.
2. Commit the coordinated frontend and Worker change. Deploy only from that
   clean commit. Back up `agent_chat_turns` before the additive migration.
3. Apply `apps/api/agent_chat_conversations.sql` remotely with Wrangler. It only
   creates a metadata table and registers `main`. Internal benchmark and
   verification namespaces are not registered or listed. The migration is
   idempotent and does not rewrite existing turns.
4. Deploy the backward-compatible Worker using `wrangler deploy --keep-vars`.
   Old clients still default to main. The old hosted and local consumers retain
   their protocol and need no restart or installed-file changes.
5. Push the complete clean commit to main and let the Vercel Git integration
   deploy it. Verify canonical `eidos.andrew-boylan.com`, not just the preview.
   Check Sources/Future and unchanged message-ingest regression.

Rollback: revert the frontend/Worker commit via Git and redeploy the previous
Worker version. Keep the additive table and chat turns; never drop or merge
conversations to roll back a presentation change. New chats remain recoverable
even if an older UI only displays main.

## Verification boundaries

The isolated browser test checks main-history preservation, multiple chats,
separate drafts and uploaded file references, running-reply isolation, model
switching and hosted/local context separation, reload, browser back, renaming,
and lost-acknowledgement recovery without duplicate sends. Its queue completions
are test fixtures, not claims about model intelligence. Local model inference is
verified separately against the real Mac mini consumer. Physical iPhone behavior
is not established by desktop mobile WebKit.
