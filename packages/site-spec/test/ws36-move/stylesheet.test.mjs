import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { composeWs20Preview, validateWs20PreviewPolicy } from '../../src/ws20-local/index.mjs';
import { composeWs19Site, createWs19ExactPreview } from '../../src/ws19-multi/index.mjs';
import { review, exportApproved } from '../../src/ws24-security/index.js';
import { WS23_NATIVE_ADAPTER_DEFAULT_CONFIG } from '../../src/ws23-verify/index.js';
import { validateStandaloneOutputFiles } from '../../src/ws27-standalone/validate.js';
import { validateRenderedHtml } from '../../../../src/ws3-define/safety.mjs';

const host = {
    session: { authenticated: true, tenantId: 't', userId: 'u' },
    site: { tenantId: 't', ownerId: 'u', id: 's', revision: '1' },
    config: { ...WS23_NATIVE_ADAPTER_DEFAULT_CONFIG, enabled: true }
  };
const json = readFileSync(new URL('../../../../tests/fixtures/ws2-define/site-spec-v2.fieldnote.json', import.meta.url), 'utf8');
const preview = composeWs20Preview();
const hash = content => createHash('sha256').update(content);

test('six sites share one local stylesheet each across 23 pages', () => {
  const pages = preview.files.filter(file => file.kind === 'page');
  const styles = preview.files.filter(file => file.kind === 'stylesheet');
  assert.equal(styles.length, 6);
  assert.equal(pages.length, 23);
  assert.equal(validateWs20PreviewPolicy(preview).ok, true);
  for (const page of pages) {
    const css = styles.find(file => file.siteId === page.siteId);
    assert.equal(css.contentType, 'text/css; charset=utf-8');
    assert.equal(css.sha256, hash(css.content).digest('hex'));
    assert.equal(css.bytes, Buffer.byteLength(css.content));
    const href = posix.relative(posix.dirname(page.localPath), css.localPath);
    const link = '<link rel="stylesheet" href="' + href + '" integrity="sha256-' +
      hash(css.content).digest('base64') + '">';
    assert.equal(page.content.split(link).length, 2);
    assert.match(page.content, /style-src &#39;self&#39;/);
    assert.doesNotMatch(page.content, /unsafe-inline|<style\b|\sstyle=/i);
    assert.equal(page.bytes, Buffer.byteLength(page.content));
    assert.ok(page.bytes <= 32768);
  }
  const max = Math.max(...pages.map(page => page.bytes));
  console.log('Largest HTML page:', max, 'bytes. Remaining:', 32768 - max);
});

test('the HTML limit counts UTF-8 bytes independently of CSS', () => {
  const html = review(host, json).files[0].content;
  const remaining = 32768 - Buffer.byteLength(html);
  const exact = html.replace('</body>', 'é'.repeat(Math.floor(remaining / 2)) +
    ' '.repeat(remaining % 2) + '</body>');
  assert.equal(Buffer.byteLength(exact), 32768);
  const checked = validateRenderedHtml(exact);
  assert.equal(checked.ok, true, JSON.stringify(checked.errors));
  assert.equal(validateRenderedHtml(exact + ' ').ok, false);
});

test('a recomputed CSS digest cannot replace the file bound by the pages', () => {
  const spec = JSON.parse(readFileSync(new URL(
    '../../src/ws19-multi/fixtures/multi-page-fieldnote.json', import.meta.url)));
  const site = composeWs19Site(spec, { scopeKey: 'site:ws36-test' });
  const files = site.files.map(file => {
    if (file.kind !== 'stylesheet') return file;
    const content = file.content + ' ';
    return { ...file, content, bytes: Buffer.byteLength(content), sha256: hash(content).digest('hex') };
  });
  assert.throws(() => createWs19ExactPreview({ ...site, files }), /stylesheet/);
  assert.equal(validateWs20PreviewPolicy({ files }).ok, false);
  const staticFiles = files.map(({ localPath, content }) => ({ path: localPath, content }));
  assert.equal(validateStandaloneOutputFiles(staticFiles).ok, false);
});

test('authenticated review binds CSS and rejects substitutions before any callback', () => {
  const result = review(host, json);
  assert.deepEqual(result.plan.manifest.map(file => file.path), ['public/index.html', 'public/site.css']);
  const [page, css] = result.files;
  const content = css.content + ' ';
  const replacement = { ...css, content, bytes: Buffer.byteLength(content), sha256: hash(content).digest('hex') };
  let calls = 0;
  for (const files of [[page], [page, replacement]]) {
    assert.throws(() => exportApproved(host, json, { ...result, files }, () => calls++), /stale_preview/);
  }
  assert.throws(() => exportApproved({ ...host, session: { ...host.session, tenantId: 'other' } },
    json, result, () => calls++), /forbidden/);
  assert.equal(calls, 0);
});

test('brand, breadcrumb, footer and section text share one edge in every site stylesheet', () => {
  for (const { content } of preview.files.filter(file => file.kind === 'stylesheet')) {
    const edge = 'max(var(--lo-density-gutter), calc((100% - var(--lo-spacing-container-max)) / 2))';
    const footer = content.match(/\.lo-footer\s*\{([^}]*)\}/)[1];
    assert.ok(footer.includes('padding-left: ' + edge) && footer.includes('padding-right: ' + edge));
    assert.match(content, /\.lo-header-bar \.lo-brand,[^{]*\.lo-nav\.lo-section \.lo-list a,[^{]*\.lo-section \.lo-nav \.lo-list a\s*\{\s*padding-left:\s*0/);
    assert.match(content, /h2\.lo-heading \+ \.lo-stack,[^{]*\{\s*margin-top:/);
  }
});
