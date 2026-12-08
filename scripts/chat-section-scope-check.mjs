import assert from 'node:assert/strict';

// Read-only navigation regression shared by isolated and canonical checks.
export async function verifyChatSectionScope(page, mobile, ready) {
  if (await page.getByRole('dialog').isVisible()) await page.getByRole('button', { name: 'Close', exact: true }).click();
  const chatUrl = page.url();
  const originalDraft = await page.locator('textarea').inputValue();
  let chatReads = 0;
  const count = request => { if (new URL(request.url()).pathname.startsWith('/api/chat')) chatReads++; };
  page.on('request', count);
  try {
    for (const section of ['Messages', 'Sources']) {
      if (mobile) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
      const appNav = page.getByRole('navigation', { name: 'Main navigation', exact: true }).filter({ visible: true });
      assert.equal(await appNav.getByRole('button', { name: 'New chat', exact: true }).count(), 0);
      await appNav.getByRole('link', { name: section, exact: true }).click();
      await page.waitForURL(url => url.pathname === `/${section.toLowerCase()}`);
      await page.getByRole('heading', { name: section, exact: true }).waitFor();
      await page.locator('[data-chat-workspace]').waitFor({ state: 'detached' });
      assert.equal(await page.getByRole('navigation', { name: 'Chats', exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'New chat', exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Open chats', exact: true }).count(), 0);
      if (mobile) {
        await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
        assert.equal(await page.getByRole('navigation', { name: 'Chats', exact: true }).count(), 0);
        assert.equal(await page.getByRole('button', { name: 'New chat', exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Close', exact: true }).click();
      } else {
        assert.equal((await page.getByRole('complementary', { name: 'Application sidebar', exact: true }).boundingBox()).width, 176);
        assert.equal(await page.getByRole('complementary', { name: 'Chat sidebar', exact: true }).count(), 0);
      }
      const readsOnSection = chatReads;
      await page.evaluate(() => {
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('eidos-chat-refresh'));
      });
      await page.waitForTimeout(350);
      assert.equal(chatReads, readsOnSection, `${section} should not fetch chat data`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.goBack(); await ready();
      assert.equal(page.url(), chatUrl);
      assert.equal(await page.locator('textarea').inputValue(), originalDraft);
      if (mobile) {
        await page.getByRole('button', { name: 'Open chats', exact: true }).click();
        await page.getByRole('navigation', { name: 'Chats', exact: true }).waitFor();
        // The chat drawer does not contain unrelated application navigation.
        assert.equal(await page.getByRole('dialog').getByRole('navigation', { name: 'Main navigation', exact: true }).count(), 0);
        await page.getByRole('button', { name: 'Close', exact: true }).click();
      } else {
        await page.getByRole('complementary', { name: 'Chat sidebar', exact: true }).waitFor();
      }
    }
  } finally { page.off('request', count); }
}
