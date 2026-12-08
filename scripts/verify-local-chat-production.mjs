// Read-only canonical-domain UI check using normal portal sign-in. Never sends
// a chat message or exports account cookies, history content or credentials.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import dotenv from '../services/telegram/node_modules/dotenv/lib/main.js';
import { chromium, webkit, devices } from 'playwright';
import { verifyChatSectionScope } from './chat-section-scope-check.mjs';

const base = 'https://eidos.andrew-boylan.com';
const env = dotenv.parse(await readFile(join(homedir(), '.eidos/.env')));
if (env.EIDOS_PORTAL_PASSWORD) process.env.EIDOS_PORTAL_PASSWORD = env.EIDOS_PORTAL_PASSWORD;
const { portalPassword } = await import('../app/lib/auth-values.ts');
for (const [name, engine, options] of [
  ['desktop', chromium, { viewport: { width: 1280, height: 900 } }],
  ['mobile-webkit', webkit, devices['iPhone 13']],
]) {
const browser = await engine.launch({ headless: true });
try {
  const context = await browser.newContext(options);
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
  await page.getByRole('menu').screenshot({ path: join(tmpdir(), `eidos-qwen9-canonical-menu-${name}.png`) });
  assert.deepEqual(errors, []);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('button', { name: 'Choose chat', exact: true }).count(), 0);
  assert.equal(await page.locator('section[aria-label="Chat"] header').count(), 0);
  if (name === 'mobile-webkit') await page.getByRole('button', { name: 'Open chats', exact: true }).click();
  const sidebar = page.getByRole('navigation', { name: 'Chats', exact: true });
  await sidebar.getByRole('button', { name: 'New chat', exact: true }).waitFor();
  await sidebar.getByRole('link', { name: 'Main chat', exact: true }).waitFor();
  await sidebar.getByRole('button', { name: 'Rename Main chat', exact: true }).click();
  await page.getByRole('textbox', { name: 'Chat name', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  // Only capture the navigation, not the user's private conversation.
  await sidebar.screenshot({ path: join(tmpdir(), `eidos-sidebar-canonical-${name}.png`) });
  const dimensions = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, viewport: innerWidth, font: getComputedStyle(document.querySelector('textarea')).fontSize }));
  assert.ok(dimensions.width <= dimensions.viewport); assert.equal(dimensions.font, '16px');
  if (name === 'mobile-webkit') {
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  await verifyChatSectionScope(page, name === 'mobile-webkit', () => page.waitForFunction(() => {
    const button = document.querySelector('button[aria-label^="Model and speed:"]');
    return button && !button.disabled;
  }));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ canonical: base, browser: name, signedInNormally, sidebar: 'passed', sectionScoped: true, appSidebarRestored: true, headerRemoved: true, groups: 'passed', qwenChoice: 'passed', dimensions,
    localOnline: history.local_online, hostedOnline: history.agent_online, chatApiStatus: response.status(),
    chatWrites: 0, errors }));
} finally { await browser.close(); }
}
