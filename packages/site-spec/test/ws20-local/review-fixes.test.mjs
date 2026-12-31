import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as ws20 from '../../src/ws20-local/index.mjs';
import { createWs20PreviewServer } from '../../src/ws20-local/cli.mjs';

const hrefs = html => [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map(match => match[1]);

test('preview navigation stays inside the selected preview over loopback and from disk', async () => {
  const bundle = ws20.composeWs20Preview();
  const root = mkdtempSync(join(tmpdir(), 'ws20-nav-'));
  for (const file of bundle.files) {
    mkdirSync(dirname(join(root, file.localPath)), { recursive: true });
    writeFileSync(join(root, file.localPath), file.content);
  }
  const server = createWs20PreviewServer({ directory: root, routeMap: ws20.buildWs20PreviewRouteMap(bundle) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    let checked = 0;
    for (const file of bundle.files.filter(entry => entry.kind === 'page' || entry.kind === 'module-preview')) {
      const scope = file.localPath.split('/').slice(0, file.kind === 'page' ? 2 : 3).join('/') + '/';
      const served = [file.localPath, file.localPath.replace(/index\.html$/, '')];
      for (const href of hrefs(file.content)) {
        if (href.startsWith('#') || /^(mailto|tel):/.test(href)) continue;
        for (const from of served) {
          const url = new URL(href, origin + '/' + from);
          assert.equal(url.pathname.startsWith('/' + scope), true, from + ' -> ' + href);
          assert.equal((await fetch(url)).status, 200, from + ' -> ' + href);
        }
        const onDisk = fileURLToPath(new URL(href, pathToFileURL(join(root, file.localPath))));
        assert.equal(onDisk.startsWith(join(root, scope)) && existsSync(onDisk) && onDisk.endsWith('.html'), true, 'disk ' + file.localPath + ' -> ' + href);
        checked += 1;
      }
    }
    assert.ok(checked > 50);
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
});

const policyFor = body => ws20.validateWs20PreviewPolicy({
  files: [{ localPath: 'index.html', kind: 'page', contentType: 'text/html; charset=utf-8', content: '<!doctype html><html><body>' + body + '</body></html>' }]
});

test('preview policy refuses executable or remote URLs hidden by HTML encoding', () => {
  for (const body of [
    '<a href="java&#x73;cript:alert(1)">x</a>',
    '<a href="&#106avascript:alert(1)">x</a>',
    '<a href=javascript&colon;alert(1)>x</a>',
    '<a href="java&Tab;scr&#10;ipt&#58;alert(1)">x</a>',
    "<a href=' &#1;VBScript&#x3A;msgbox'>x</a>",
    '<a x=a"b href="d&#97;ta:image/svg+xml,x">x</a>',
    '<a xlink:href="&#x6A;avascript:alert(1)">x</a>'
  ]) {
    const result = policyFor(body);
    assert.equal(result.ok, false, body);
    assert.equal(result.summary.noExecutableContent, false, body);
  }
  assert.equal(policyFor('<a href="&#x2f;&#47;evil.example">x</a>').summary.noRemoteAssets, false);
  assert.equal(policyFor('<meta http-equiv="ref&#114;esh" content="0">').ok, false);
  assert.equal(policyFor('<a href="../about/index.html?a=1&amp;b=2#lo-1">x</a><a href="mailto:a@example.test">y</a>').ok, true);
});
