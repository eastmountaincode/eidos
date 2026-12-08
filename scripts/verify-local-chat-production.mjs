// Read-only canonical-domain UI check using normal portal sign-in. Never sends
// a chat message or exports account cookies, history content or credentials.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import dotenv from '../services/telegram/node_modules/dotenv/lib/main.js';
import { chromium } from 'playwright';

const base = 'https://eidos.andrew-boylan.com';
const env = dotenv.parse(await readFile(join(homedir(), '.eidos/.env')));
if (env.EIDOS_PORTAL_PASSWORD) process.env.EIDOS_PORTAL_PASSWORD = env.EIDOS_PORTAL_PASSWORD;
const { portalPassword } = await import('../app/lib/auth-values.ts');
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  let signedInNormally = false;
  if (new URL(page.url()).pathname === '/login') {
    await page.getByLabel('Password', { exact: true }).fill(portalPassword());
    await page.getByRole('button', { name: 'Enter', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/', { timeout: 15000 });
    signedInNormally = true;
  }
  const picker = page.getByRole('button', { name: /^Model and speed:/ });
  await page.waitForFunction(() => {
    const button = document.querySelector('button[aria-label^="Model and speed:"]');
    return button && !button.disabled;
  });
  const response = await page.request.get(`${base}/api/chat`);
  assert.equal(response.status(), 200);
  const history = await response.json();
  assert.equal(history.local_online, true);
  await picker.click();
  assert.ok(await page.getByText('API / hosted', { exact: true }).isVisible());
  assert.ok(await page.getByText('Local', { exact: true }).isVisible());
  await page.getByRole('menuitemradio', { name: 'Qwen3.5 9B', exact: true }).click();
  assert.equal(await page.getByRole('menuitemradio', { name: /^Fast/ }).count(), 0);
  await page.getByRole('menu').screenshot({ path: join(tmpdir(), 'eidos-qwen9-canonical-menu.png') });
  assert.deepEqual(errors, []);
  await page.keyboard.press('Escape');
  assert.ok(await page.getByRole('button', { name: 'New chat', exact: true }).isVisible());
  await page.getByRole('button', { name: 'Choose chat', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Main chat', exact: true }).waitFor();
  assert.ok(await page.getByRole('menuitem', { name: 'Rename chat', exact: true }).isVisible());
  console.log(JSON.stringify({ canonical: base, signedInNormally, groups: 'passed', qwenChoice: 'passed',
    localOnline: history.local_online, hostedOnline: history.agent_online, chatApiStatus: response.status(),
    chatWrites: 0, errors }));
} finally { await browser.close(); }
