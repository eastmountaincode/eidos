// Run against a local production build: npm run start -- --port 3127
// npx playwright install chromium webkit (once), then npm run test:chat-markdown:browser
// --live-history reads the reported saved response without changing any messages.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright';

const base = process.env.CHAT_TEST_URL || 'http://127.0.0.1:3127';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Use a local test server, never a production auth bypass.');
let response = `This is an **M4 Mac mini** with *24 GB unified memory*.

| Model | Download | Assessment |
|---|---:|---|
| [Qwen3.5 9B](https://ollama.com/library/qwen3.5:9b) | 6.6–7.6 GB | **My first choice.** |
| Gemma 4 12B | 8 GB | Comfortable. |
| Ministral 3 14B | 9.1 GB | Feasible. |
| Qwen3.8 27B | 18 GB | A stretch. |`;

if (process.argv.includes('--live-history')) {
  const config = {};
  for (const line of (await readFile(join(homedir(), '.eidos/.env'), 'utf8')).split('\n')) {
    const match = line.match(/^([A-Z_]+)=(.*)$/);
    if (match) config[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  const result = await fetch(new URL('/api/agent-chat', config.EIDOS_WORKER_URL), {
    headers: { Authorization: `Bearer ${config.EIDOS_API_TOKEN}`, 'User-Agent': 'Eidos/0.1' },
  });
  assert.equal(result.status, 200);
  const history = await result.json();
  const turn = history.turns.find(item => item.id === 'aa703099-8c85-4a1a-9248-d227b3f57991');
  assert.ok(turn?.response.includes('| Model |'), 'Reported response must be present unchanged in saved history.');
  response = turn.response;
}

const turn = (id, seq, text) => ({ id, seq, conversation_id: 'test', prompt: '**User syntax stays literal**', response: text,
  status: 'completed', revision: 1, error: null, model: null, settings_json: null, attachments_json: '[]' });
const extra = `## Formatting checks

1. First item
2. Second item

> A quote

Inline \`code\` and a fenced block:

\`\`\`text
${'long-code-line-'.repeat(35)}
\`\`\`

![Blocked image](https://example.invalid/tracker.png)

[Unsafe](javascript:alert%281%29)

<script>window.__markdownExecuted = true</script>`;

for (const [name, engine, options] of [
  ['desktop', chromium, { viewport: { width: 1360, height: 1000 } }],
  ['mobile-webkit', webkit, devices['iPhone 13']],
]) {
  const browser = await engine.launch({ headless: true });
  try {
    const context = await browser.newContext(options);
    await context.addCookies([{ name: 'eidos_portal', value: process.env.CHAT_TEST_SESSION || 'local-session', url: base }]);
    const page = await context.newPage();
    const errors = [];
    const imageRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.url().includes('example.invalid')) imageRequests.push(request.url()); });
    await page.route('**/api/chat?*', route => route.fulfill({ json: {
      turns: route.request().url().includes('before=') ? [turn('older', 1, '**Earlier history renders too.**')] : [],
      agent_online: true, has_more: false,
    } }));
    await page.route('**/api/chat', route => route.fulfill({ json: {
      turns: [turn('reported', 2, response), turn('checks', 3, extra)], agent_online: true, has_more: true,
    } }));
    await page.goto(base);
    await page.locator('#turn-reported table').waitFor();
    const reported = page.locator('#turn-reported [data-chat-response]');
    assert.equal(await reported.locator('tbody tr').count(), 4);
    assert.ok(await reported.locator('strong').count() > 0);
    const link = reported.getByRole('link', { name: 'Qwen3.5 9B', exact: true });
    assert.equal(await link.getAttribute('href'), 'https://ollama.com/library/qwen3.5:9b');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.ok(!(await reported.innerText()).includes('|---'));
    assert.ok((await page.locator('#turn-reported').innerText()).includes('**User syntax stays literal**'));
    assert.equal(await page.locator('#turn-checks script, #turn-checks img, #turn-checks a[href^="javascript:"]').count(), 0);
    assert.equal(await page.evaluate(() => Boolean(window.__markdownExecuted)), false);
    assert.deepEqual(imageRequests, []);
    assert.equal(await page.locator('#turn-checks h2').innerText(), 'Formatting checks');
    assert.equal(await page.locator('#turn-checks ol li').count(), 2);
    const dimensions = await page.evaluate(() => {
      const code = document.querySelector('#turn-checks pre');
      const log = document.querySelector('[role="log"]');
      const tables = [...document.querySelectorAll('.eidos-chat-table')];
      return { viewport: innerWidth, document: document.documentElement.scrollWidth,
        log: { width: log.clientWidth, scroll: log.scrollWidth },
        code: { width: code.clientWidth, scroll: code.scrollWidth, overflow: getComputedStyle(code).overflowX },
        tables: tables.map(table => ({ width: table.clientWidth, scroll: table.scrollWidth, overflow: getComputedStyle(table).overflowX })),
        composerFont: getComputedStyle(document.querySelector('textarea')).fontSize };
    });
    assert.ok(dimensions.document <= dimensions.viewport, JSON.stringify(dimensions));
    assert.ok(dimensions.log.scroll <= dimensions.log.width + 1, JSON.stringify(dimensions));
    assert.ok(dimensions.code.scroll > dimensions.code.width);
    assert.equal(dimensions.code.overflow, 'auto');
    assert.ok(dimensions.tables.every(table => table.overflow === 'auto'));
    if (name === 'mobile-webkit') {
      assert.ok(dimensions.tables.some(table => table.scroll > table.width), 'Wide tables must scroll, not squeeze their text.');
      const table = page.getByRole('region', { name: 'Response table' }).first();
      await table.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => document.querySelector('.eidos-chat-table').scrollLeft > 0);
    }
    assert.equal(dimensions.composerFont, '16px');
    await page.getByRole('button', { name: 'Earlier messages' }).click();
    await page.locator('#turn-older strong').waitFor();
    assert.equal(await page.locator('#turn-older strong').innerText(), 'Earlier history renders too.');
    await page.reload();
    await page.locator('#turn-reported table').waitFor();
    assert.equal(await page.locator('#turn-reported tbody tr').count(), 4);
    await page.locator('[role="log"]').evaluate(log => {
      log.dispatchEvent(new WheelEvent('wheel', { deltaY: -10000 }));
      log.scrollTop = 0;
    });
    await page.waitForFunction(() => document.querySelector('[role="log"]').scrollTop === 0);
    await page.screenshot({ path: join(tmpdir(), `eidos-markdown-${name}.png`) });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ browser: name, savedResponse: process.argv.includes('--live-history'), rows: 4,
      olderHistory: 'passed', refresh: 'passed', security: 'passed', errors, dimensions }));
  } finally {
    await browser.close();
  }
}
