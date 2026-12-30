// WS10 unsafe markup and fixture safety tests (M2 hub #313, work thread #336).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws9 from '../../src/ws9-compose/index.mjs';
import {
  scanFixtureMarkup,
  scanNonHtmlArtifact,
  scanUnsafeMarkup
} from '../../src/ws10-independent/index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_DIR = join(ROOT, 'packages/site-spec/src/ws9-compose/fixtures');
const fixture = name => JSON.parse(readFileSync(join(FIXTURE_DIR, name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

test('generated proof pages pass the unsafe markup scan with no unsafe elements, styles, links or secrets', () => {
  const proofs = [
    ['proof-nonprofit.json', 'site:ws9-nonprofit', 'https://cedar-ring.example'],
    ['proof-home-services.json', 'site:ws9-home-services', 'https://copper-latch.example']
  ];
  for (const [file, scopeKey, origin] of proofs) {
    const spec = fixture(file);
    const bundle = ws9.composeWs9Site(spec, { scopeKey, origin });
    for (const page of bundle.renderResult.pages) {
      const scan = scanUnsafeMarkup(page.html, {
        path: page.path,
        spec,
        plan: bundle.renderResult.slots,
        layout: bundle.mode,
        currentPage: page.path.includes('/about/') ? 'about' : page.path.includes('/services/') ? 'services' : page.path.includes('/contact/') ? 'contact' : 'index',
        validateLinks: true,
        allowMailto: false,
        instanceId: bundle.renderResult.slots.root.instanceId
      });
      assert.equal(scan.ok, true, page.path + ': ' + scan.errors.map(error => error.code + ' ' + error.message).join('; '));
      assert.equal(scan.errorCount, 0);
    }
    for (const fileEntry of bundle.files.filter(entry => !entry.path.endsWith('.html'))) {
      const scan = scanNonHtmlArtifact(fileEntry.content, { path: fileEntry.path });
      assert.equal(scan.ok, true, fileEntry.path + ': ' + scan.errors.map(error => error.code).join(', '));
    }
  }
});

test('unsafe markup vectors are refused with specific codes', () => {
  const cases = [
    ['<div><script>alert(1)</script></div>', 'unsafe_script_tag'],
    ['<div><img src="x"></div>', 'unsafe_embedded_element'],
    ['<div><iframe src="https://evil.example"></iframe></div>', 'unsafe_embedded_element'],
    ['<div><form action="/x"><input></form></div>', 'unsafe_embedded_element'],
    ['<div><a href="#main" onclick="alert(1)">x</a></div>', 'unsafe_event_handler'],
    ['<div style="color:red">x</div>', 'unsafe_inline_style'],
    ['<div><a href="javascript:alert(1)">x</a></div>', 'unsafe_scheme'],
    ['<div><a href="https://evil.example">x</a></div>', 'unsafe_external_link'],
    ['<div><a href="mailto:owner@example.com">x</a></div>', 'unsafe_external_link'],
    ['<div><!-- comment -->x</div>', 'unsafe_html_comment'],
    ['<div><style type="text/css">[data-lo-scope="lo-0123456789ab"] { color: red; }</style></div>', 'unsafe_style_attributes'],
    ['<div><style>[data-lo-scope="lo-0123456789ab"] { background: url(https://evil.example/x.png); }</style></div>', 'unsafe_css_url'],
    ['<div><style>@import "https://evil.example/x.css";</style></div>', 'unsafe_css_import'],
    ['<div><style>@font-face { font-family: x; src: local(x); }</style></div>', 'unsafe_css_font_face'],
    ['<div><style>[data-lo-scope="lo-0123456789ab"] { color: red !important; }</style></div>', 'unsafe_css_important'],
    ['<div><style>@keyframes spin { from { opacity: 0; } to { opacity: 1; } }</style></div>', 'unsafe_css_keyframes'],
    ['<div><style>[data-lo-scope="lo-0123456789ab"] { behavior: url(x); }</style></div>', 'unsafe_css_behavior'],
    ['<div><style>[data-lo-scope="lo-0123456789ab"] { width: expression(alert(1)); }</style></div>', 'unsafe_css_expression'],
    ['<div><span class="evil-class">x</span></div>', 'unsafe_class_token'],
    ['<div tabindex="0">x</div>', 'unsafe_tabindex'],
    ['<div srcdoc="<p>x</p>"></div>', 'unsafe_srcdoc'],
    ['<div><style>[data-lo-scope="lo-0123456789ab"] { color: #ff0000; }</style></div>', 'unsafe_scoped_css', {
      instanceId: 'lo-0123456789ab',
      allowedVars: {}
    }]
  ];
  for (const [html, expectedCode, options] of cases) {
    const scan = scanUnsafeMarkup(html, { path: 'vector.html', ...(options ?? {}) });
    assert.equal(scan.ok, false, 'expected refusal for ' + html);
    assert.ok(scan.errors.some(error => error.code === expectedCode),
      html + ' should include ' + expectedCode + ' but got ' + scan.errors.map(error => error.code).join(', '));
  }
});

test('tampered proof HTML and injected markup are refused', () => {
  const spec = fixture('proof-nonprofit.json');
  const bundle = ws9.composeWs9Site(spec, { scopeKey: 'site:ws9-nonprofit', origin: 'https://cedar-ring.example' });
  const html = bundle.renderResult.pages[0].html;

  const injectedScript = html.replace('</body>', '<script>alert(1)</script></body>');
  const scriptScan = scanUnsafeMarkup(injectedScript, { path: 'tampered.html' });
  assert.equal(scriptScan.ok, false);
  assert.ok(scriptScan.errors.some(error => error.code === 'unsafe_script_tag'));

  const injectedLink = html.replace('href="#main"', 'href="https://evil.example/phish"');
  const linkScan = scanUnsafeMarkup(injectedLink, {
    path: 'tampered-link.html',
    spec,
    plan: bundle.renderResult.slots,
    layout: bundle.mode,
    currentPage: 'index',
    validateLinks: true
  });
  assert.equal(linkScan.ok, false);
  assert.ok(linkScan.errors.some(error => error.code === 'unsafe_external_link'));

  const injectedMailto = html.replace('href="#main"', 'href="mailto:fake@example.com"');
  const mailtoScan = scanUnsafeMarkup(injectedMailto, { path: 'tampered-mailto.html', allowMailto: false });
  assert.equal(mailtoScan.ok, false);
  assert.ok(mailtoScan.errors.some(error => error.code === 'unsafe_external_link'));

  const injectedSecret = html.replace('</body>', '<!-- ghp_' + 'q'.repeat(36) + ' --></body>');
  const secretScan = scanUnsafeMarkup(injectedSecret, { path: 'tampered-secret.html' });
  assert.equal(secretScan.ok, false);
  assert.ok(secretScan.errors.some(error => error.code === 'secret_detected' || error.code === 'gh_token' || /secret/i.test(error.code)));
});

test('fixture markup scan accepts clean proofs and refuses unsafe copy or secrets', () => {
  assert.equal(scanFixtureMarkup(fixture('proof-nonprofit.json'), { path: 'nonprofit' }).ok, true);
  assert.equal(scanFixtureMarkup(fixture('proof-home-services.json'), { path: 'home-services' }).ok, true);
  assert.equal(scanFixtureMarkup(fixture('module-examples.json'), { path: 'examples' }).ok, true);

  const unsafe = clone(fixture('proof-nonprofit.json'));
  unsafe.modules[5].props.items[0].question = '<script>alert(1)</script>';
  const unsafeScan = scanFixtureMarkup(unsafe, { path: 'unsafe' });
  assert.equal(unsafeScan.ok, false);
  assert.ok(unsafeScan.errors.some(error => error.code === 'unsafe_markup_tag'));

  const event = clone(fixture('proof-nonprofit.json'));
  event.tagline = 'Click onload=alert(1) now';
  assert.ok(scanFixtureMarkup(event, { path: 'event' }).errors.some(error => error.code === 'unsafe_event_handler'));

  const scheme = clone(fixture('proof-nonprofit.json'));
  scheme.about = 'Visit javascript:alert(1) for more';
  assert.ok(scanFixtureMarkup(scheme, { path: 'scheme' }).errors.some(error => error.code === 'unsafe_scheme'));

  const template = clone(fixture('proof-nonprofit.json'));
  template.tagline = 'Hello {{name}}';
  assert.ok(scanFixtureMarkup(template, { path: 'template' }).errors.some(error => error.code === 'unsafe_template_syntax'));

  const secret = clone(fixture('proof-nonprofit.json'));
  secret.tagline = 'token ghp_' + 'q'.repeat(36);
  assert.ok(scanFixtureMarkup(secret, { path: 'secret' }).errors.some(error => /secret|token/i.test(error.code)));
});

test('non-HTML proof artifacts reject scripts and secrets but accept sitemap/robots content', () => {
  const cleanXml = '<?xml version="1.0" encoding="UTF-8"?><urlset><url><loc>https://cedar-ring.example/</loc></url></urlset>';
  assert.equal(scanNonHtmlArtifact(cleanXml, { path: 'sitemap.xml' }).ok, true);
  assert.equal(scanNonHtmlArtifact('User-agent: *\nAllow: /\n', { path: 'robots.txt' }).ok, true);
  const badXml = cleanXml.replace('</urlset>', '<script>alert(1)</script></urlset>');
  assert.ok(scanNonHtmlArtifact(badXml, { path: 'sitemap.xml' }).errors.some(error => error.code === 'unsafe_artifact_markup'));
  const secret = scanNonHtmlArtifact('ghp_' + 'q'.repeat(36), { path: 'robots.txt' });
  assert.equal(secret.ok, false);
  assert.ok(secret.errors.some(error => /secret/i.test(error.code)));
});
