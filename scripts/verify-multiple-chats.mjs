// Full browser -> authenticated Next proxy -> Worker -> D1 -> queue -> browser
// verification using an isolated local database. No user history or cloud writes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, webkit, devices } from 'playwright';
import { verifyChatSectionScope } from './chat-section-scope-check.mjs';

const { Miniflare } = createRequire(new URL('../apps/api/package.json', import.meta.url))('miniflare');
const mf = new Miniflare({ modules: true, modulesRoot: new URL('..', import.meta.url).pathname,
  scriptPath: new URL('../apps/api/src/index.js', import.meta.url).pathname, compatibilityDate: '2026-06-01',
  bindings: { EIDOS_API_TOKEN: 'verification-only' }, d1Databases: { DB: 'multi-chat-verification' },
  durableObjects: { MESSAGE_JOB_WAKE: { className: 'MessageJobWake', useSQLite: true } },
});
const db = await mf.getD1Database('DB');
for (const file of ['agent_chat.sql', 'agent_chat_conversations.sql', 'source_entries.sql']) {
  for (const sql of (await readFile(new URL(`../apps/api/${file}`, import.meta.url), 'utf8')).split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(sql).run();
}
await db.prepare(`INSERT INTO agent_chat_turns (id, conversation_id, prompt, response, status, session_id)
  VALUES (?, 'main', 'Original chat preserved', 'Original answer preserved', 'completed', 'main-session')`).bind(crypto.randomUUID()).run();
const base = 'http://127.0.0.1:3141';
const session = 'multi-chat-verification';
let serverLog = '';
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3141'], {
  env: { ...process.env, EIDOS_WORKER_URL: String(await mf.ready), EIDOS_API_TOKEN: 'verification-only',
    EIDOS_CHAT_CONVERSATION: '', EIDOS_PORTAL_SESSION_SECRET: session, EIDOS_PORTAL_PASSWORD: 'verification-only' },
});
server.stdout.on('data', data => { serverLog = (serverLog + data).slice(-6000); });
server.stderr.on('data', data => { serverLog = (serverLog + data).slice(-6000); });
async function agent(path, body, method = 'POST') {
  const response = await mf.dispatchFetch(`http://localhost/api/agent-chat${path}`, {
    method, headers: { Authorization: 'Bearer verification-only', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.ok(response.ok, `Worker ${path}: ${response.status}`);
  return response.json();
}
try {
  for (let i = 0; ; i++) {
    try { await fetch(base); break; } catch { if (i > 80) throw new Error(serverLog); await sleep(250); }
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
      await page.route('**/api/messages?*', route => route.fulfill({ json: { status: 'active', topConversations: [] } }));
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const picker = page.getByRole('button', { name: /^Model and speed:/ });
      async function ready() { await page.waitForFunction(() => {
        const button = document.querySelector('button[aria-label^="Model and speed:"]');
        return button && !button.disabled && document.querySelector('[data-conversation]')?.dataset.conversation === (new URL(location.href).searchParams.get('chat') || 'main');
      }); }
      async function chooseModel(label) {
        await picker.click();
        assert.ok(await page.getByText('API / hosted', { exact: true }).isVisible());
        assert.ok(await page.getByText('Local', { exact: true }).isVisible());
        await page.getByRole('menuitemradio', { name: label, exact: true }).click();
        await page.keyboard.press('Escape');
      }
      async function sidebar() {
        if (name === 'mobile-webkit' && !await page.getByRole('dialog').isVisible()) {
          await page.getByRole('button', { name: 'Open chats', exact: true }).click();
        }
        await page.getByRole('navigation', { name: 'Chats', exact: true }).waitFor();
        return page.getByRole('navigation', { name: 'Chats', exact: true });
      }
      async function closeSidebar() {
        if (name === 'mobile-webkit') {
          await page.getByRole('button', { name: 'Close', exact: true }).click();
          await page.getByRole('dialog').waitFor({ state: 'hidden' });
        }
      }
      async function newChat() {
        const previous = page.url();
        await sidebar();
        await page.getByRole('button', { name: 'New chat', exact: true }).click();
        await page.waitForURL(url => url.href !== previous && url.searchParams.get('chat')?.startsWith('chat-'));
        await ready();
        assert.equal(await page.locator('li[id^="turn-"]').count(), 0);
        return new URL(page.url()).searchParams.get('chat');
      }
      async function select(title) {
        const previous = page.url();
        await (await sidebar()).getByRole('link', { name: title, exact: true }).click();
        await page.waitForURL(url => url.href !== previous);
        await ready();
      }
      async function send(prompt) {
        await page.locator('textarea').fill(prompt);
        const response = page.waitForResponse(response => response.url() === `${base}/api/chat` && response.request().method() === 'POST');
        await page.getByRole('button', { name: 'Send message', exact: true }).click();
        const result = await response;
        assert.ok(result.ok(), `Send ${result.status()}`);
        return (await result.json()).turn;
      }
      await page.goto(base); await ready();
      await page.getByText('Original answer preserved', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Choose chat', exact: true }).count(), 0);
      assert.equal(await page.locator('section[aria-label="Chat"] header').count(), 0);
      const a = await newChat();
      await chooseModel('Qwen3.5 9B');
      assert.equal(await picker.innerText(), 'Qwen9');
      assert.ok(!/Mac mini|Codex|·|text chat, no tools/.test(await page.locator('body').innerText()));
      await page.locator('textarea').fill('Draft for A');
      const b = await newChat();
      assert.ok((await picker.innerText()).includes('Sol'));
      assert.equal(await page.locator('textarea').inputValue(), '');
      await page.locator('textarea').fill('Draft for B');
      await page.goto(`${base}/?chat=${a}`); await ready();
      assert.equal(await page.locator('textarea').inputValue(), 'Draft for A');
      assert.equal(await picker.innerText(), 'Qwen9');
      const titleA = `${name} project A`;
      const turnA = await send(titleA);
      assert.equal(turnA.conversation_id, a);
      const claimA = (await agent('/claim', { provider: 'local', conversation: a })).turn;
      assert.deepEqual(claimA.history, []);
      assert.equal(claimA.resume_session_id, null);
      // Leave a running chat; another chat remains usable and has no inherited context.
      await page.goto(`${base}/?chat=${b}`); await ready();
      assert.equal(await page.locator('textarea').inputValue(), 'Draft for B');
      assert.equal(await page.locator(`#turn-${turnA.id}`).count(), 0);
      await chooseModel('GPT-6 Astra');
      let titleB = `${name} project B`;
      const turnB = await send(titleB);
      const claimB = (await agent('/claim', { provider: 'hosted', conversation: b })).turn;
      assert.deepEqual(claimB.history, []); assert.equal(claimB.resume_session_id, null);
      assert.equal(JSON.parse(claimB.settings_json).model, 'gpt-6-astra');
      await agent(`/turns/${turnA.id}`, { claim_token: claimA.claim_token, status: 'completed', response: 'Answer A only', model: 'local:qwen3.5:9b-q4_K_M', provider: 'local' }, 'PATCH');
      await agent(`/turns/${turnB.id}`, { claim_token: claimB.claim_token, status: 'completed', response: 'Answer B only', model: 'gpt-6-astra', session_id: 'session-b' }, 'PATCH');
      await page.getByText('Answer B only', { exact: true }).waitFor({ timeout: 15000 });
      assert.equal(await page.getByText('Answer A only', { exact: true }).count(), 0);
      await select(titleA);
      await page.getByText('Answer A only', { exact: true }).waitFor();
      assert.equal(await page.getByText('Answer B only', { exact: true }).count(), 0);
      assert.equal(await picker.innerText(), 'Qwen9');
      // A model switch inside A retains only A's reference history, not B/main.
      await chooseModel('GPT-6.1 Sol');
      const switched = await send('Continue A with hosted model');
      const claimSwitch = (await agent('/claim', { provider: 'hosted', conversation: a })).turn;
      assert.equal(claimSwitch.resume_session_id, null);
      assert.deepEqual(claimSwitch.history.map(row => row.prompt), [titleA]);
      assert.ok(claimSwitch.prompt.includes('Answer A only'));
      assert.ok(!claimSwitch.prompt.includes('Answer B only'));
      await agent(`/turns/${switched.id}`, { claim_token: claimSwitch.claim_token, status: 'completed', response: 'Hosted continuation A', model: 'gpt-6.1-sol', session_id: 'session-a' }, 'PATCH');
      await page.getByText('Hosted continuation A', { exact: true }).waitFor({ timeout: 15000 });
      // Rename belongs to a row, including an inactive chat; never switch its context.
      const beforeRename = page.url();
      await page.locator('textarea').fill('Still drafting A');
      await (await sidebar()).getByRole('button', { name: `Rename ${titleB}`, exact: true }).click();
      await page.getByRole('textbox', { name: 'Chat name', exact: true }).fill(`${name} B renamed`);
      await page.route('**/api/chat/conversations', route => route.request().method() === 'PATCH'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Rename verification failure' }) }) : route.continue());
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Rename verification failure' }).waitFor();
      assert.equal((await db.prepare('SELECT title FROM agent_chat_conversations WHERE id = ?').bind(b).first()).title, titleB);
      await page.unroute('**/api/chat/conversations');
      await page.getByRole('textbox', { name: 'Chat name', exact: true }).press('Enter');
      titleB = `${name} B renamed`;
      await page.getByRole('navigation', { name: 'Chats', exact: true }).getByRole('link', { name: titleB, exact: true }).waitFor();
      assert.equal(page.url(), beforeRename);
      assert.equal(await page.locator('textarea').inputValue(), 'Still drafting A');
      await page.getByRole('button', { name: `Rename ${titleA}`, exact: true }).click();
      await page.getByRole('textbox', { name: 'Chat name', exact: true }).fill('Discard this name');
      await page.getByRole('textbox', { name: 'Chat name', exact: true }).press('Escape');
      await page.getByRole('navigation', { name: 'Chats', exact: true }).getByRole('link', { name: titleA, exact: true }).waitFor();
      await page.getByRole('button', { name: `Rename ${titleA}`, exact: true }).click();
      await page.getByRole('textbox', { name: 'Chat name', exact: true }).fill(`${name} renamed`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByRole('navigation', { name: 'Chats', exact: true }).getByRole('link', { name: `${name} renamed`, exact: true }).waitFor();
      await closeSidebar();
      await page.reload(); await ready();
      assert.equal(await page.locator('li[id^="turn-"]').count(), 2);
      await select(titleB);
      assert.equal(await picker.innerText(), 'Astra');
      await page.goBack(); await ready();
      assert.equal(new URL(page.url()).searchParams.get('chat'), a);
      assert.ok((await picker.innerText()).includes('Sol'));
      if (name === 'desktop') {
        // Completed draft attachments are recoverable in their own chat only.
        await page.evaluate(id => sessionStorage.setItem(`eidos-chat-attachments-v2:${id}`, JSON.stringify([
          { id: crypto.randomUUID(), name: 'draft-a.txt', size: 12, sha256: 'a'.repeat(64) },
        ])), a);
        await page.reload(); await ready();
        await page.getByText('draft-a.txt', { exact: true }).waitFor();
        await select(titleB);
        assert.equal(await page.getByText('draft-a.txt', { exact: true }).count(), 0);
        await select(`${name} renamed`);
        await page.getByText('draft-a.txt', { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Remove draft-a.txt', exact: true }).click();
        const c = await newChat();
        await chooseModel('Qwen3.5 9B');
        // Simulate a lost acknowledgement AFTER the Worker durably queued a send.
        let delivered;
        await page.route('**/api/chat', async route => {
          if (route.request().method() !== 'POST') return route.continue();
          const response = await route.fetch();
          delivered = (await response.json()).turn;
          await route.abort('failed');
        });
        await page.locator('textarea').fill('Lost acknowledgement C');
        await page.getByRole('button', { name: 'Send message', exact: true }).click();
        await page.getByRole('button', { name: 'Confirm delivery', exact: true }).waitFor();
        assert.equal(delivered.conversation_id, c);
        await page.unroute('**/api/chat');
        await select(titleB);
        assert.equal(await page.getByRole('button', { name: 'Confirm delivery', exact: true }).count(), 0);
        assert.equal(await page.getByRole('log', { name: 'Conversation' }).getByText('Lost acknowledgement C', { exact: true }).count(), 0);
        await select('Lost acknowledgement C');
        await page.locator(`#turn-${delivered.id}`).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Confirm delivery', exact: true }).count(), 0);
        assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM agent_chat_turns WHERE conversation_id = ?').bind(c).first()).n, 1);
        const claim = (await agent('/claim', { provider: 'local', conversation: c })).turn;
        await agent(`/turns/${claim.id}`, { claim_token: claim.claim_token, status: 'completed', response: 'Recovered C', model: 'local:qwen3.5:9b-q4_K_M', provider: 'local' }, 'PATCH');
        await page.getByText('Recovered C', { exact: true }).waitFor({ timeout: 15000 });
        await select(`${name} renamed`);
      }
      const dimensions = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth, font: getComputedStyle(document.querySelector('textarea')).fontSize }));
      assert.ok(dimensions.width <= dimensions.viewport); assert.equal(dimensions.font, '16px');
      assert.deepEqual(errors, []);
      await sidebar();
      await page.screenshot({ path: join(tmpdir(), `eidos-multiple-chats-${name}.png`) });
      const rows = await page.locator('[data-chat-id]').evaluateAll(items => items.map(item => item.dataset.chatId));
      const expectedRows = (await db.prepare('SELECT id FROM agent_chat_conversations ORDER BY seq DESC').all()).results.map(row => row.id).filter(id => rows.includes(id));
      assert.deepEqual(rows, expectedRows);
      if (name === 'mobile-webkit') {
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        assert.ok(await page.getByRole('button', { name: 'Open chats', exact: true }).evaluate(el => el === document.activeElement));
        await page.screenshot({ path: join(tmpdir(), 'eidos-sidebar-mobile-conversation.png') });
      }
      await verifyChatSectionScope(page, name === 'mobile-webkit', ready);
      // A long list is independently scrollable and still exposes every older chat.
      for (let i = 0; i < 55; i++) await agent('/conversations', { id: `chat-${crypto.randomUUID()}` });
      await page.reload(); await ready(); await sidebar();
      await page.getByRole('button', { name: 'Earlier chats', exact: true }).waitFor();
      while (await page.getByRole('button', { name: 'Earlier chats', exact: true }).count()) {
        const count = await page.locator('[data-chat-id]').count();
        await page.getByRole('button', { name: 'Earlier chats', exact: true }).click();
        await page.waitForFunction(n => document.querySelectorAll('[data-chat-id]').length > n, count);
      }
      const allRows = await page.locator('[data-chat-id]').evaluateAll(items => items.map(item => item.dataset.chatId));
      assert.deepEqual(allRows, (await db.prepare('SELECT id FROM agent_chat_conversations ORDER BY seq DESC').all()).results.map(row => row.id));
      await page.getByRole('navigation', { name: 'Chats', exact: true }).getByRole('link', { name: 'Main chat', exact: true }).click();
      await ready(); await page.getByText('Original answer preserved', { exact: true }).waitFor();
      console.log(JSON.stringify({ browser: name, isolatedChats: 2, mainPreserved: true, modelSwitch: true, drafts: true,
        backgroundReplyIsolation: true, renameReload: true, browserBack: true,
        sidebar: true, sectionScoped: true, appSidebarRestored: true, headerRemoved: true, renameInactiveChat: true, renameFailureRecovery: true, chronologicalPagination: true,
        ...(name === 'desktop' ? { draftAttachmentIsolation: true, lostAcknowledgementRecovery: true } : {}), dimensions, errors }));
    } finally { await browser.close(); }
  }
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM agent_chat_turns WHERE conversation_id = 'main'").first()).n, 1);
} finally { server.kill('SIGTERM'); await mf.dispose(); }
