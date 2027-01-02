// WS29 pure audit helper tests: checkout/form claim detection, scoped CSS
// validation and markup/link guards.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  auditLinks,
  auditMarkupA11y,
  auditScopedCssHtml,
  scanForUnsupportedClaims
} from '../../src/ws29-integration/index.js';

const APPEARANCE = Object.freeze({
  preset: 'fieldnote',
  colorMode: 'light',
  density: 'comfortable'
});

test('unsupported checkout/form-send claims are detected while honest negation is allowed', () => {
  for (const html of [
    '<html><body><form action="/checkout"><button>Buy now</button></form></body></html>',
    '<html><body><a href="/checkout">Checkout now</a></body></html>',
    '<html><body><p>Payment successful</p></body></html>',
    '<html><body><p>Your message has been sent.</p></body></html>',
    '<html><body><p>Thanks for your message</p></body></html>',
    '<html><body><p>Submitted successfully</p></body></html>'
  ]) {
    const result = scanForUnsupportedClaims(html);
    assert.equal(result.ok, false, html);
    assert.ok(result.findings.length > 0);
  }
  // Honest policy/simulation wording is not a checkout or send claim.
  for (const html of [
    '<html><body><p>Fictional terms: sample pricing only, no real payment is collected.</p></body></html>',
    '<html><body><p>Offline mock only: nothing was sent and no provider was called.</p></body></html>',
    '<html><body><p>Delivery is not verified yet.</p><p>Thanks, your message was submitted. Delivery is not verified yet.</p></body></html>'
  ]) {
    const result = scanForUnsupportedClaims(html, { allowSubmittedNotice: true });
    assert.equal(result.ok, true, html + ' -> ' + JSON.stringify(result.findings));
  }
  // A configured approved form is only accepted when explicitly allowed.
  const configured = '<!doctype html><html><body><form action="https://demo-form.acct.workers.dev/submit" method="post">' +
    '<label for="lo-name">Name</label><input id="lo-name" name="name"><button type="submit">Send</button></form></body></html>';
  assert.equal(scanForUnsupportedClaims(configured).ok, false);
  assert.equal(scanForUnsupportedClaims(configured, { allowApprovedForm: true }).ok, true);
});

test('scoped CSS audit accepts composed WS2 CSS and rejects unscoped or unsafe CSS', async () => {
  const { composeWs18Site, WS18_INDUSTRY_PRESETS } = await import('../../src/ws18-industry/index.mjs');
  const { readFileSync } = await import('node:fs');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
  const preset = WS18_INDUSTRY_PRESETS[0];
  const spec = JSON.parse(readFileSync(
    resolve(root, 'packages/site-spec/src/ws18-industry/' + preset.fixture), 'utf8'));
  const bundle = composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin });
  const good = auditScopedCssHtml(bundle.renderResult.pages[0].html, {
    stylesheet: bundle.renderResult.stylesheet,
    appearance: {
      preset: bundle.preset,
      colorMode: bundle.colorMode,
      density: bundle.density,
      branding: bundle.branding
    }
  });
  assert.equal(good.ok, true, JSON.stringify(good.failures));
  assert.equal(good.hasFocusVisible, true);
  assert.equal(good.hasTouchTarget, true);
  assert.equal(good.hasReducedMotion, true);
  assert.ok(good.mediaQueries.some(query => query.includes('640px')));

  const unscoped = auditScopedCssHtml(
    '<div class="lo-root" data-lo-scope="lo-0123456789ab"><style>body{color:red}</style></div>',
    { appearance: APPEARANCE }
  );
  assert.equal(unscoped.ok, false);
  assert.ok(unscoped.failures.some(failure => failure.startsWith('validate_scoped_css')));
  assert.ok(unscoped.failures.includes('missing_responsive_breakpoints'));

  const unsafe = auditScopedCssHtml(
    '<div class="lo-root" data-lo-scope="lo-0123456789ab">' +
    '<style>[data-lo-scope="lo-0123456789ab"] .x{background:url(https://evil.example/x.png)}' +
    '@import url(https://evil.example/x.css);</style></div>',
    { appearance: APPEARANCE }
  );
  assert.equal(unsafe.ok, false);
  assert.ok(unsafe.failures.includes('css_url_forbidden'));
  assert.ok(unsafe.failures.includes('css_import_forbidden'));
});

test('markup accessibility and link audits refuse unsafe/external artifacts', () => {
  const unsafeMarkup = auditMarkupA11y(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;"></head>' +
    '<body><main><h1>One</h1><h1>Two</h1><form action="/checkout"><input name="x"></form>' +
    '<script>alert(1)</script><a href="#other" tabindex="2">Skip</a></main></body></html>',
    { label: 'unsafe', layout: 'multi-page', responsiveNav: true }
  );
  assert.equal(unsafeMarkup.ok, false);
  for (const failure of ['h1_count_invalid', 'form_forbidden', 'input_forbidden',
    'script_forbidden', 'positive_tabindex', 'aria_current_missing',
    'responsive_menu_summary_missing', 'skip_link_missing']) {
    assert.ok(unsafeMarkup.failures.includes(failure), 'expected failure ' + failure +
      ' in ' + JSON.stringify(unsafeMarkup.failures));
  }

  const files = new Map([
    ['index.html', '<a href="/about/">About</a><a href="#main">Skip</a><main id="main"></main>'],
    ['about/index.html', '<main id="main"><a href="/">Home</a><a href="mailto:hello@example.example">Email</a></main>']
  ]);
  const routeMap = new Map([
    ['/', { localPath: 'index.html', path: 'public/index.html' }],
    ['/about/', { localPath: 'about/index.html', path: 'public/about/index.html' }]
  ]);
  const pages = [
    { label: 'index', html: files.get('index.html'), urlPath: '/' },
    { label: 'about', html: files.get('about/index.html'), urlPath: '/about/' }
  ];
  const ok = auditLinks({
    pages,
    routeMap,
    filesByLocalPath: files,
    contactEmail: 'hello@example.example'
  });
  assert.equal(ok.ok, true, JSON.stringify(ok.failures));
  assert.equal(ok.linkCount, 4);

  const external = auditLinks({
    pages: [{ label: 'bad', html: '<a href="https://evil.example">x</a>', urlPath: '/' }],
    routeMap,
    filesByLocalPath: files,
    contactEmail: 'hello@example.example'
  });
  assert.equal(external.ok, false);
  assert.equal(external.failures[0].reason, 'external_or_scheme_href');

  const traversal = auditLinks({
    pages: [{ label: 'bad', html: '<a href="/../secret/">x</a>', urlPath: '/' }],
    routeMap,
    filesByLocalPath: files,
    contactEmail: 'hello@example.example'
  });
  assert.equal(traversal.ok, false);
  assert.equal(traversal.failures[0].reason, 'unsafe_href');
});
