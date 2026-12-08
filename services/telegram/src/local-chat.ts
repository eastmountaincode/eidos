import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { config } from './config.js';
import { parseChatSettings, isLocalChatModel } from '../../../shared/chat-settings.mjs';
import { parseAttachments } from '../../../shared/chat-attachments.mjs';
import { WakeChannel } from './wake-channel.js';
import { buildLocalMessages, generateLocalReply, readLocalMemory, LocalChatError, type LocalHistory } from './local-model.js';

type Turn = { id: string; prompt: string; claim_token: string; settings_json: string; attachments_json?: string; history?: LocalHistory[] };
type Saved = { id: string; payload: Record<string, unknown> };
const filter = process.env.EIDOS_CHAT_CONVERSATION;
if (filter && !/^[a-zA-Z0-9_-]{1,80}$/.test(filter)) throw new Error('Invalid conversation filter');
const outbox = resolve(config.workspacePath, `data/sessions/local-chat-outbox${filter ? `-${filter}` : ''}.json`);
const shutdown = new AbortController();
let stopping = false;
class ApiError extends Error { constructor(readonly status: number) { super(`Local chat API request failed (${status})`); } }

async function request<T>(path: string, body: unknown, method = 'POST'): Promise<T> {
  const response = await fetch(new URL(`/api/agent-chat${path}`, config.messages.workerUrl), {
    method, headers: { Authorization: `Bearer ${config.messages.apiToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(35000)]),
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.json() as Promise<T>;
}
async function save(result: Saved) {
  await mkdir(dirname(outbox), { recursive: true });
  await writeFile(`${outbox}.tmp`, JSON.stringify(result), { mode: 0o600 });
  await rename(`${outbox}.tmp`, outbox);
}
async function deliver() {
  let result: Saved;
  try { result = JSON.parse(await readFile(outbox, 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  try {
    await request(`/turns/${result.id}`, result.payload, 'PATCH');
    await unlink(outbox);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      await rename(outbox, `${outbox}.undelivered-${result.id}-${Date.now()}`);
      console.error('[local-chat] Preserved a conflicting reply', result.id); return;
    }
    throw error;
  }
}
async function processTurn(turn: Turn) {
  const controller = new AbortController();
  const signal = AbortSignal.any([shutdown.signal, controller.signal]);
  let partial = '', lastSaved = '', updating = false, finalizing = false;
  let pending: Promise<void> = Promise.resolve();
  const heartbeat = setInterval(() => {
    if (updating) return;
    updating = true;
    const snapshot = partial;
    pending = request(`/turns/${turn.id}`, { claim_token: turn.claim_token, provider: 'local',
      ...(snapshot !== lastSaved ? { response: snapshot } : {}) }, 'PATCH')
      .then(() => { lastSaved = snapshot; }).catch(error => {
        console.error('[local-chat] Reply update failed', String(error));
        if (error instanceof ApiError && error.status === 409) controller.abort();
      }).finally(() => { updating = false; });
  }, 2000);
  try {
    const settings = parseChatSettings(JSON.parse(turn.settings_json));
    if (!isLocalChatModel(settings.model)) throw new LocalChatError('This model is not supported by the local runner.');
    if (parseAttachments(JSON.parse(turn.attachments_json || '[]')).length) throw new LocalChatError('Qwen9 currently supports text chat only.');
    const memory = await readLocalMemory(config.workspacePath, config.messages.workerUrl || '', config.messages.apiToken || '', signal);
    const messages = buildLocalMessages(turn.prompt, turn.history, memory);
    const result = await generateLocalReply({ messages, signal, onPartialText: text => { partial = text; } });
    clearInterval(heartbeat); await pending;
    if (signal.aborted) throw new LocalChatError('The local turn was interrupted. Please retry.');
    finalizing = true;
    await save({ id: turn.id, payload: { claim_token: turn.claim_token, provider: 'local', status: 'completed',
      response: result.text, model: result.model, usage: result.usage } });
    if (!stopping) await deliver();
    console.log('[local-chat] Completed', turn.id, result.model, JSON.stringify(result.usage));
  } catch (error) {
    clearInterval(heartbeat); await pending;
    if (finalizing) throw error;
    if (!stopping) {
      console.error('[local-chat] Failed', turn.id, String(error));
      await save({ id: turn.id, payload: { claim_token: turn.claim_token, provider: 'local', status: 'failed', response: partial,
        error: error instanceof LocalChatError ? error.message : 'Local chat could not finish. No hosted model was used. Please retry.' } });
      await deliver();
    }
  } finally { clearInterval(heartbeat); }
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopping = true; shutdown.abort(); });
if (!config.messages.workerUrl || !config.messages.apiToken) throw new Error('Missing Eidos Worker configuration');
const wakeUrl = new URL('/api/agent-chat/connect?provider=local', config.messages.workerUrl);
const wake = new WakeChannel(wakeUrl.href, config.messages.apiToken, shutdown.signal);
console.log('[local-chat] Started local-only consumer');
while (!stopping) {
  try {
    const revision = wake.revision;
    await deliver();
    const { turn } = await request<{ turn: Turn | null }>('/claim', { provider: 'local', ...(filter ? { conversation: filter } : {}) });
    if (turn) await processTurn(turn);
    else await wake.waitSince(revision);
  } catch (error) {
    if (stopping) break;
    console.error('[local-chat]', String(error));
    await sleep(5000, undefined, { signal: shutdown.signal }).catch(() => {});
  }
}
