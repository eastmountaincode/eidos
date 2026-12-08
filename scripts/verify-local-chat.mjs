// Local browser verification. --live uses an isolated conversation in the real
// Worker, the real local consumer, and two tightly scoped hosted continuity turns.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolve, join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { chromium, webkit, devices } from 'playwright';
import dotenv from '../services/telegram/node_modules/dotenv/lib/main.js';

const live = process.argv.includes('--live');
const root = resolve(homedir(), '.eidos');
const privateEnv = dotenv.parse(await readFile(join(root, '.env')));
const worker = privateEnv.EIDOS_WORKER_URL;
const token = privateEnv.EIDOS_API_TOKEN;
assert.ok(worker && token);
const conversation = `local-verify-${Date.now()}`;
const base = 'http://127.0.0.1:3139';
const session = 'local-chat-browser-verification';
const localModel = 'local:qwen3.5:9b-q4_K_M';
const code = `maple-${crypto.randomUUID().slice(0, 8)}`;
const marker = `amber-${crypto.randomUUID().slice(0, 8)}`;
let stopping = false;
let serverLog = '';
const env = { ...process.env, EIDOS_HOME: root, EIDOS_WORKER_URL: worker, EIDOS_API_TOKEN: token,
  EIDOS_CHAT_CONVERSATION: conversation, EIDOS_PORTAL_SESSION_SECRET: session,
  EIDOS_PORTAL_PASSWORD: 'local-verification-only',
  CODEX_BINARY: join(root, 'runtime/codex-0.171.0/node_modules/.bin/codex') };
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3139'], { env });
server.stdout.on('data', data => { serverLog = (serverLog + data).slice(-10000); });
server.stderr.on('data', data => { serverLog = (serverLog + data).slice(-10000); });

async function agent(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(new URL(`/api/agent-chat${path}`, worker), {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(35000),
  });
  assert.ok(response.ok, `Worker request ${path} failed (${response.status})`);
  return response.json();
}
let hostedLoop;
const observations = [];
try {
  for (let i = 0; ; i++) {
    try { await fetch(base); break; } catch { if (i > 80) throw new Error(`Local server did not start: ${serverLog}`); await sleep(250); }
  }
  if (live) {
    // Use the unchanged Codex adapter, exactly as the existing hosted worker does.
    for (const key of ['EIDOS_HOME', 'EIDOS_WORKER_URL', 'EIDOS_API_TOKEN', 'CODEX_BINARY']) process.env[key] = env[key];
    const { sendMessage } = await import('../services/telegram/src/codex.ts');
    hostedLoop = (async () => {
      while (!stopping) {
        const { turn } = await agent('/claim', { conversation, provider: 'hosted' });
        if (!turn) { await sleep(250); continue; }
        const settings = JSON.parse(turn.settings_json);
        const result = await sendMessage(turn.prompt, { profile: 'personal', channel: 'web', sourceRef: `eidos-chat:${turn.id}`,
          resumeSessionId: turn.resume_session_id || undefined, retryTransient: false, settings });
        await agent(`/turns/${turn.id}`, { claim_token: turn.claim_token, status: result.error ? 'failed' : 'completed',
          response: result.text, error: result.error, session_id: result.sessionId || undefined, model: settings.model, usage: result.usage }, 'PATCH');
      }
    })();
  }
  for (const [name, engine, options] of [
    ['desktop', chromium, { viewport: { width: 1280, height: 900 } }],
    ['mobile-webkit', webkit, devices['iPhone 13']],
  ]) {
    const browser = await engine.launch({ headless: true });
    try {
      const context = await browser.newContext(options);
      await context.addCookies([{ name: 'eidos_portal', value: session, url: base }]);
      const page = await context.newPage();
      const errors = [];
      const sends = [];
      const turns = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => {
        if (request.url() === `${base}/api/chat` && request.method() === 'POST') sends.push(request.postDataJSON());
      });
      if (!live) await page.route('**/api/chat**', async route => {
        if (new URL(route.request().url()).pathname === '/api/chat/conversations') return route.fulfill({ json: { conversations: [{ id: 'main', seq: 1, title: 'Main chat' }], has_more: false } });
        if (route.request().method() === 'POST') {
          const body = route.request().postDataJSON();
          const turn = { ...body, seq: turns.length + 1, status: 'completed', revision: 1, model: body.settings.model,
            response: '**Local reply**', settings_json: JSON.stringify(body.settings), attachments_json: '[]' };
          turns.push(turn);
          return route.fulfill({ json: { turn } });
        }
        return route.fulfill({ json: { turns, has_more: false, agent_online: true, local_online: false } });
      });
      await page.goto(base);
      const picker = page.getByRole('button', { name: /^Model and speed:/ });
      await picker.waitFor();
      await picker.click();
      assert.ok(await page.getByText('API / hosted', { exact: true }).isVisible());
      assert.ok(await page.getByText('Local', { exact: true }).isVisible());
      await page.getByRole('menuitemradio', { name: 'Qwen3.5 9B', exact: true }).click();
      assert.equal(await page.getByRole('menuitemradio', { name: /^Fast/ }).count(), 0);
      await page.keyboard.press('Escape');
      assert.ok(await page.getByRole('button', { name: 'Attach files', exact: true }).isDisabled());
      if (!live) assert.ok(await page.getByText('Local runner offline', { exact: true }).isVisible());
      await page.reload();
      await page.getByRole('button', { name: /Model and speed: Qwen3.5 9B/ }).waitFor();
      await page.waitForFunction(() => !document.querySelector('button[aria-label^="Model and speed:"]')?.disabled);
      async function select(model) {
        await picker.click(); await page.getByRole('menuitemradio', { name: model, exact: true }).click();
        await page.keyboard.press('Escape');
      }
      async function send(prompt, expected, model) {
        await page.locator('textarea').fill(prompt);
        const response = page.waitForResponse(response => response.url() === `${base}/api/chat` && response.request().method() === 'POST');
        await page.getByRole('button', { name: 'Send message', exact: true }).click();
        const queued = await response;
        assert.ok(queued.ok(), `Send failed (${queued.status()})`);
        const { turn } = await queued.json();
        const item = page.locator(`#turn-${turn.id}`);
        await item.waitFor();
        await page.waitForFunction(id => {
          const row = document.querySelector(`#turn-${id}`);
          return row && !row.querySelector('[role="status"]') && (row.querySelector('[data-chat-response]') || row.querySelector('button'));
        }, turn.id, { timeout: 180000 });
        const stored = live ? (await agent(`?conversation=${conversation}`)).turns.find(row => row.id === turn.id) : turns.at(-1);
        assert.equal(stored.status, 'completed');
        assert.equal(stored.model, model);
        const rendered = await item.locator('[data-chat-response]').innerText();
        for (const value of expected) assert.ok(rendered.includes(value), `${name}: expected ${value}, got ${rendered}`);
        observations.push({ browser: name, turn: turn.id, model, continuity: 'passed' });
        console.log(JSON.stringify(observations.at(-1)));
      }
      if (live && name === 'desktop') {
        await select('GPT-6.1 Sol');
        await send(`Integration verification only. Remember code ${code}. Reply only with that code. Do not use tools.`, [code], 'gpt-6.1-sol');
        await select('Qwen3.5 9B');
        await send('What verification code did we just establish? Reply with only the code.', [code], localModel);
        await send(`Remember the local marker ${marker}. Reply only with that marker.`, [marker], localModel);
        await send('Repeat our verification code and local marker, separated by a slash.', [code, marker], localModel);
        await select('GPT-6.1 Sol');
        await send('Repeat our verification code and the marker established in local chat. Reply only code/marker. Do not use tools.', [code, marker], 'gpt-6.1-sol');
      } else if (!live) {
        await send('Local browser check', ['Local reply'], localModel);
        assert.deepEqual(sends.at(-1).settings, { model: localModel, speed: 'standard' });
      }
      await select('Qwen3.5 9B');
      await page.reload();
      await page.getByRole('button', { name: /Model and speed: Qwen3.5 9B/ }).waitFor();
      await page.waitForFunction(() => !document.querySelector('button[aria-label^="Model and speed:"]')?.disabled);
      if (live) assert.equal(await page.locator('li[id^="turn-"]').count(), 5, 'All saved integration turns must render after refresh.');
      const dimensions = await page.evaluate(() => ({ viewport: innerWidth, width: document.documentElement.scrollWidth,
        composerFont: getComputedStyle(document.querySelector('textarea')).fontSize }));
      assert.ok(dimensions.width <= dimensions.viewport);
      assert.equal(dimensions.composerFont, '16px');
      assert.deepEqual(errors, []);
      await picker.click();
      await page.getByText('Local', { exact: true }).waitFor();
      await page.screenshot({ path: join(tmpdir(), `eidos-qwen9-${name}.png`) });
      console.log(JSON.stringify({ browser: name, live, conversation, groups: 'passed', localFastHidden: true,
        filesDisabled: true, preferenceReload: 'passed', dimensions, errors }));
    } finally { await browser.close(); }
  }
  console.log(JSON.stringify({ event: 'verification_complete', live, conversation, verifiedTurns: observations.length }));
} finally {
  stopping = true;
  try { await hostedLoop; } finally { server.kill('SIGTERM'); }
}
