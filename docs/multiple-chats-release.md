# Separate chats

Chats live in the app's left sidebar, with **New chat** and a pencil/rename
control on each row. There is no chat chooser dropdown or conversation header.
Chats are ordered newest-created first, with paged access to earlier chats;
there is no sort selector. Names come from the first message, and any chat can
be renamed without opening it or changing the active conversation. The original
conversation stays at `main`, shown as Main chat; no turns are moved or deleted.

Desktop uses one persistent 240px sidebar, not a second chat-only panel. Mobile
uses the existing navigation button to open a modal sidebar, with focus trapping,
Escape/close and focus restoration. The existing compact mobile app bar remains;
the redundant conversation-specific header is removed on all screen sizes.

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

## Sidebar-only update (2026-12-08)

The sidebar change is frontend-only; no D1 migration, Worker deployment, runner
restart, model download or history rewrite is needed. Run the build and tests
below, commit/push through Git integration, then verify the canonical deployment
with `node --import tsx scripts/verify-local-chat-production.mjs`. That production
check uses normal sign-in, inspects desktop and mobile, opens/cancels rename and
does not send, rename or create any real chat. Roll back this presentation change
with a Git revert; leave the backend and chat records untouched.

## Original multiple-chat rollout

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
and lost-acknowledgement recovery without duplicate sends. Sidebar tests also
cover newest-first ordering and long-list pagination, inactive-chat renaming,
rename failure/retry/cancel, mobile drawer focus, and absence of the old header.
Its queue completions
are test fixtures, not claims about model intelligence. Local model inference is
verified separately against the real Mac mini consumer. Physical iPhone behavior
is not established by desktop mobile WebKit.
