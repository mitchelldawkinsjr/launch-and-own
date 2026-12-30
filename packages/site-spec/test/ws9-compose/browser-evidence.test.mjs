// WS9 committed browser-evidence verification (M2 hub #313, work thread #335).
// Runs in the zero-install site-spec CI job without Playwright: it verifies the
// committed browser evidence report and screenshot files from the real Chromium
// run of packages/site-spec/src/ws9-compose/browser-evidence.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const EVIDENCE_DIR = join(ROOT, 'packages/site-spec/test/ws9-compose/evidence');
const REPORT = join(EVIDENCE_DIR, 'browser-evidence.json');
const SCRIPT = join(ROOT, 'packages/site-spec/src/ws9-compose/browser-evidence.mjs');

test('committed browser evidence covers both proof sites at 375/768/1440 with screenshots and zero failures', () => {
  assert.ok(existsSync(SCRIPT), 'browser evidence script must exist');
  assert.ok(existsSync(REPORT), 'browser-evidence.json must be committed');
  const evidence = JSON.parse(readFileSync(REPORT, 'utf8'));
  assert.equal(evidence.schema, 'launch-and-own/ws9-browser-evidence');
  assert.equal(evidence.version, 1);
  assert.equal(evidence.ok, true);
  assert.equal(evidence.browser.name, 'chromium');
  assert.match(evidence.browser.version, /^\d+\./);
  assert.deepEqual(evidence.viewports.map(entry => entry.width), [375, 768, 1440]);
  assert.equal(evidence.summary.caseCount, 15);
  assert.equal(evidence.summary.passed, 15);
  assert.equal(evidence.summary.failed, 0);
  assert.deepEqual(evidence.summary.widths, [375, 768, 1440]);
  assert.equal(evidence.summary.screenshotCount, 15);
  assert.deepEqual(evidence.summary.pagesPerSite, { nonprofit: 1, 'home-services': 4 });

  assert.equal(evidence.proofs.length, 2);
  const nonprofit = evidence.proofs.find(proof => proof.id === 'nonprofit');
  const home = evidence.proofs.find(proof => proof.id === 'home-services');
  assert.ok(nonprofit && home);
  assert.equal(nonprofit.preset, 'fieldnote');
  assert.equal(home.preset, 'signal');
  assert.notEqual(nonprofit.branding.accent, home.branding.accent);
  assert.equal(nonprofit.repeatedModuleIds.includes('faq.accordion'), true);
  assert.equal(home.repeatedModuleIds.includes('gallery.grid'), true);
  assert.equal(nonprofit.omittedOriginalVariants.includes('testimonials.quote-grid'), true);
  assert.equal(home.omittedOriginalVariants.includes('testimonials.quote-grid'), true);

  const results = evidence.results;
  assert.equal(results.length, 15);
  for (const siteId of ['nonprofit', 'home-services']) {
    for (const width of [375, 768, 1440]) {
      const cases = results.filter(result => result.site === siteId && result.width === width);
      assert.ok(cases.length > 0, siteId + ' must have results at ' + width);
      if (siteId === 'nonprofit') assert.equal(cases.length, 1);
      else assert.equal(cases.length, 4);
    }
  }
  for (const result of results) {
    assert.equal(result.passed, true, result.site + ' ' + result.page + ' ' + result.width + ' must pass');
    for (const [check, value] of Object.entries(result.checks)) {
      assert.equal(value, true, result.site + ' ' + result.page + ' ' + result.width + ' check ' + check + ' must pass');
    }
    assert.ok(result.measurements.scrollWidth <= result.measurements.innerWidth, 'no horizontal overflow');
    assert.equal(result.consoleErrors.length, 0);
    assert.equal(result.pageErrors.length, 0);
    assert.equal(result.requestFailures.length, 0);
    assert.equal(result.externalRequests.length, 0);
    assert.equal(result.keyboard.skipActivation.hash, '#main');
    assert.equal(result.keyboard.focusRing.outlineStyle, 'solid');
    assert.ok(Number.parseFloat(result.keyboard.focusRing.outlineWidth) >= 2);
    assert.equal(result.reducedMotion.matches, true);
    assert.equal(result.reducedMotion.allZero, true);
    assert.equal(result.reducedMotion.activeAnimations, 0);
    if (result.keyboard.faq.applicable) {
      assert.equal(result.keyboard.faq.opened, true);
      assert.equal(result.keyboard.faq.closed, true);
    }
    assert.ok(result.screenshot.startsWith('screenshots/'));
    const screenshotPath = join(EVIDENCE_DIR, result.screenshot);
    assert.ok(existsSync(screenshotPath), result.screenshot + ' must exist');
    const bytes = readFileSync(screenshotPath);
    assert.equal(bytes.byteLength, result.screenshotBytes);
    assert.ok(bytes.byteLength > 10000, 'screenshot must contain rendered page content');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), result.screenshotSha256);
    assert.ok(statSync(screenshotPath).size > 0);
  }
  assert.ok(existsSync(join(EVIDENCE_DIR, 'screenshots/nonprofit/index-375.png')));
  assert.ok(existsSync(join(EVIDENCE_DIR, 'screenshots/nonprofit/index-768.png')));
  assert.ok(existsSync(join(EVIDENCE_DIR, 'screenshots/nonprofit/index-1440.png')));
  assert.ok(existsSync(join(EVIDENCE_DIR, 'screenshots/home-services/index-375.png')));
  assert.ok(existsSync(join(EVIDENCE_DIR, 'screenshots/home-services/about-768.png')));
  assert.ok(existsSync(join(EVIDENCE_DIR, 'screenshots/home-services/services-1440.png')));
  assert.ok(existsSync(join(EVIDENCE_DIR, 'screenshots/home-services/contact-375.png')));
});
