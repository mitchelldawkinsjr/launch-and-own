// WS6 — the activation shell in a real browser.
//
// The Node suite proves the request surface and the honesty audit; this spec
// renders the same server-rendered screens inside the real onboarding page
// shell and checks what only a browser can: no axe violations, no horizontal
// overflow or undersized touch targets at 390 px, working keyboard access to
// the Add disclosure and its labelled fields, and the progress semantics a
// screen reader relies on.
//
// No network, no credential, no secret material: the journey below is the
// same mocked WS4/WS5 harness the Node tests use.

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

import { pageShell } from '../../onboarding/ui.mjs';
import { SHELL_CSS } from '../../onboarding/activation-shell/index.mjs';
import {
  DISCOVERED_SITES,
  createShellHarness,
  defaultProviderSession,
  formsConsentMissingSession,
  seedLiveFoundation,
  seedLiveService
} from './scenario.mjs';

const MOBILE = { width: 390, height: 844 };

async function render(page, screen) {
  await page.setContent(pageShell({
    title: screen.title, body: screen.body, css: SHELL_CSS
  }), { waitUntil: 'load' });
}

async function expectNoAxe(page, label) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.map(item => item.id + ': ' + item.help + ' — ' +
    item.nodes.map(node => node.target.join(' ')).join(', ')), label).toEqual([]);
}

// Drive the normal supported flow once and keep every rendered screen.
async function journey() {
  const harness = createShellHarness({ providerSession: formsConsentMissingSession() });
  await seedLiveFoundation(harness);
  const screens = [];
  screens.push(await harness.shell.board());

  const consent = await harness.shell.add({
    form: harness.form({
      site: 'managed_4242_pages-proj-01',
      service: 'forms',
      'ack_forms-cost-privacy-acknowledgement': 'yes'
    })
  });
  screens.push(consent);
  const blockedId = harness.jobIdOf(consent);

  harness.grant('cloudflare', ['d1.write', 'workers-scripts.admin']);
  const review = await harness.shell.recheck({ form: harness.form({ job: blockedId }) });
  screens.push(review);
  const jobId = harness.jobIdOf(review);

  const approved = await harness.shell.approve({
    form: harness.form({ job: jobId, review: harness.reviewId(jobId) })
  });
  screens.push(approved);
  const live = await harness.shell.apply({ form: harness.form({ job: jobId }) });
  screens.push(live);
  return { harness, screens, jobId };
}

// The error-recovery surfaces are part of the requirement too: a chooser, a
// stale board, an honest refusal and a lost review must be as usable as the
// happy path.
async function recoveryScreens() {
  const multi = createShellHarness({
    sites: [
      DISCOVERED_SITES[0],
      { ...DISCOVERED_SITES[0], siteId: 'managed_4242_pages-proj-02',
        repositoryName: 'esp-maple-clinic', repositoryId: 919191,
        pagesProjectName: 'esp-maple-clinic-site' }
    ]
  });
  const chooser = await multi.shell.board();

  const stale = createShellHarness({
    capabilities: ({ snapshot }) => ({ ...snapshot, expiresAt: 1 })
  });
  await seedLiveFoundation(stale);
  const staleBoard = await stale.shell.board();

  const refusal = createShellHarness();
  await seedLiveFoundation(refusal);
  await refusal.shell.board();
  await refusal.shell.add({ form: refusal.form({
    site: 'managed_4242_pages-proj-01', service: 'analytics',
    'ack_analytics-privacy-acknowledgement': 'yes'
  }) });
  const duplicate = await refusal.shell.add({ form: refusal.form({
    site: 'managed_4242_pages-proj-01', service: 'analytics',
    'ack_analytics-privacy-acknowledgement': 'yes'
  }) });

  const lost = createShellHarness();
  await seedLiveFoundation(lost);
  await lost.shell.board();
  const add = await lost.shell.add({ form: lost.form({
    site: 'managed_4242_pages-proj-01', service: 'analytics',
    'ack_analytics-privacy-acknowledgement': 'yes'
  }) });
  lost.shell.jobContext.drop(lost.jobIdOf(add));
  const lostReview = await lost.shell.job({ job: lost.jobIdOf(add) });

  return [chooser, staleBoard, duplicate, lostReview];
}

test.describe('WS6 activation shell', () => {
  test('every journey screen is axe-clean on desktop and mobile', async ({ page }) => {
    const { screens } = await journey();
    expect(screens.length).toBe(5);

    for (const viewport of [{ width: 1280, height: 900 }, MOBILE]) {
      await page.setViewportSize(viewport);
      for (const screen of screens) {
        await render(page, screen);
        await expectNoAxe(page, screen.title + ' at ' + viewport.width + 'px');
      }
    }
  });

  test('mobile layout has no horizontal overflow and keeps touch targets', async ({ page }) => {
    const { screens } = await journey();
    await page.setViewportSize(MOBILE);

    for (const screen of screens) {
      await render(page, screen);
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, screen.title + ' must not scroll sideways').toBeLessThanOrEqual(1);

      const targets = await page.locator('main .btn, main button, main summary').evaluateAll(nodes =>
        nodes.map(node => ({
          text: node.textContent.trim(),
          height: Math.round(node.getBoundingClientRect().height)
        })));
      expect(targets.length).toBeGreaterThan(0);
      for (const target of targets) {
        expect(target.height, '"' + target.text + '" is a 44px touch target')
          .toBeGreaterThanOrEqual(44);
      }
    }
  });

  test('the board exposes one labelled page heading and a keyboard Add disclosure', async ({ page }) => {
    const { screens } = await journey();
    await page.setViewportSize(MOBILE);
    await render(page, screens[0]);

    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 2, name: 'Your website services' })).toBeVisible();

    const forms = page.locator('#forms');
    const summary = forms.locator('summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(forms.locator('details')).toHaveAttribute('open', '');
    await expect(forms.getByRole('checkbox')).toBeVisible();
    await forms.getByRole('checkbox').focus();
    await page.keyboard.press('Space');
    await expect(forms.getByRole('checkbox')).toBeChecked();
    await forms.getByRole('button', { name: 'Add Contact forms' }).focus();
    await expect(forms.getByRole('button', { name: 'Add Contact forms' })).toBeFocused();

    // No field asks for an account fact the sign-in already knows.
    const names = await forms.locator('input:not([type=hidden])').evaluateAll(nodes =>
      nodes.map(node => node.name));
    expect(names).toEqual(['ack_forms-cost-privacy-acknowledgement']);
  });

  test('progress and live screens expose status, step and alert semantics', async ({ page }) => {
    const { screens } = await journey();
    const progress = screens[3];
    await render(page, progress);
    await expect(page.getByRole('status').first()).toBeVisible();
    await expect(page.locator('li[aria-current="step"]')).toHaveCount(1);

    const live = screens[4];
    await render(page, live);
    await expect(page.getByRole('status')).toContainText('Verified live');
    await expect(page.getByRole('link', { name: 'Open your website' })).toHaveAttribute(
      'href', 'https://esp-willow-studio-site.pages.dev');
    await expect(page.getByRole('link', { name: /Manage/ }).first()).toBeVisible();
  });

  test('the consent screen names the allow action without a copied credential', async ({ page }) => {
    const { screens } = await journey();
    const consent = screens[1];
    await render(page, consent);
    await expect(page.getByRole('link', { name: 'Allow in Cloudflare' })).toHaveAttribute(
      'href', /\/connect\/cloudflare\?purpose=forms/);
    await expect(page.locator('input[type=password]')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/wrangler|npm |npx /i);
    await expect(page.getByRole('button', { name: 'I allowed it — check again' })).toBeVisible();
    await expectNoAxe(page, 'consent');
  });

  test('every recovery screen is axe-clean and touch-safe on mobile', async ({ page }) => {
    const screens = await recoveryScreens();
    expect(screens.map(screen => screen.title)).toEqual([
      'Choose one of your websites',
      'Your website services',
      'That step could not continue',
      'Start Visitor insights again'
    ]);

    for (const viewport of [{ width: 1280, height: 900 }, MOBILE]) {
      await page.setViewportSize(viewport);
      for (const screen of screens) {
        await render(page, screen);
        await expectNoAxe(page, screen.title + ' at ' + viewport.width + 'px');
      }
    }

    await page.setViewportSize(MOBILE);
    for (const screen of screens) {
      await render(page, screen);
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, screen.title + ' must not scroll sideways').toBeLessThanOrEqual(1);

      const targets = await page.locator('main .btn, main button, main summary').evaluateAll(nodes =>
        nodes.map(node => ({
          text: node.textContent.trim(),
          height: Math.round(node.getBoundingClientRect().height)
        })));
      expect(targets.length).toBeGreaterThan(0);
      for (const target of targets) {
        expect(target.height, '"' + target.text + '" is a 44px touch target')
          .toBeGreaterThanOrEqual(44);
      }
    }

    // The lost review never claims it is continuing; it offers the honest way
    // out, and that exit is a real accessible control.
    await render(page, screens[3]);
    await expect(page.getByRole('alert')).toContainText('no longer held by this server session');
    await expect(page.getByRole('button', { name: 'Close this activation' })).toBeVisible();
  });

  test('the email card offers verified addresses when provider consent is missing', async ({ page }) => {
    const providerSession = defaultProviderSession();
    const harness = createShellHarness({
      providerSession,
      siteDomains: () => ['www.willow-studio.com', 'shop.willow-studio.com']
    });
    await seedLiveFoundation(harness);
    await seedLiveService(harness, 'domain', {
      jobId: 'was-seed-domain',
      params: { pages_domain: { hostname: 'www.willow-studio.com' } }
    });
    providerSession.scopes.cloudflare = providerSession.scopes.cloudflare
      .filter(scope => scope !== 'email-routing-rule.write');
    await page.setViewportSize(MOBILE);
    await render(page, await harness.shell.board());

    const card = page.locator('#email_routing');
    await expect(card.getByText('Needs your provider permission')).toBeVisible();
    await card.locator('summary').click();
    const select = card.getByLabel('The website address receiving email');
    await expect(select).toBeVisible();
    expect(await select.locator('option').allTextContents())
      .toEqual(['shop.willow-studio.com', 'www.willow-studio.com']);
    const typed = await card.locator('input:not([type=hidden]):not([type=checkbox])').evaluateAll(nodes =>
      nodes.map(node => node.name));
    expect(typed).toEqual(['destination'], 'only the new inbox is typed');
    expect(Math.round(await select.evaluate(node => node.getBoundingClientRect().height)))
      .toBeGreaterThanOrEqual(44);
    await expectNoAxe(page, 'email card');
  });
});
