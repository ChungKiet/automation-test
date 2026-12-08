import { test, expect } from '../../support/fixtures';
import AxeBuilder from '@axe-core/playwright';
import { SEEDED_ADMIN } from '../../support/factories';
import { LoginPage } from '../../support/pages';
import { knownBug } from '../../support/known-bug';

/**
 * Accessibility checks (axe-core, WCAG 2.0/2.1 A & AA) on the pages a real user hits:
 * the public login page and the admin dashboard behind it.
 *
 * Gate on serious/critical impact only — those are the issues that actually block
 * keyboard and screen-reader users; the full violation list is attached to the report
 * so lower-impact items are visible without failing the build on every minor nit.
 */
const scan = (page: import('@playwright/test').Page) =>
  new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

async function assertNoSeriousViolations(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo) {
  const results = await scan(page);
  await testInfo.attach('axe-results', { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const summary = serious.map((v) => `${v.impact} · ${v.id} (${v.nodes.length}) — ${v.help}`).join('\n');
  expect(serious, `serious/critical accessibility violations:\n${summary}`).toEqual([]);
}

test.describe('Accessibility @a11y @e2e', () => {
  test('WEB-20 login page has no serious accessibility violations', async ({ page }, testInfo) => {
    knownBug('BUG-18', 'Login page fails WCAG AA colour contrast');
    await new LoginPage(page).goto();
    await assertNoSeriousViolations(page, testInfo);
  });

  test('WEB-21 admin dashboard has no serious accessibility violations', async ({ page }, testInfo) => {
    knownBug('BUG-19', 'Admin dashboard has a button with no accessible name and an image with no alt text');
    await new LoginPage(page).login(SEEDED_ADMIN.email, SEEDED_ADMIN.password);
    await page.goto('/Home/Dashboard');
    await assertNoSeriousViolations(page, testInfo);
  });
});
