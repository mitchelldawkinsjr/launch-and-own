import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRenderedHtml } from '../../../../src/ws3-define/index.mjs';
import { validateModuleRegistry } from '../../src/ws5-implement/index.mjs';
import { renderWs14Module, WS14_RENDERERS, WS14_MODULE_REGISTRY, WS14_VARIANT_IDS } from '../../src/ws14-trust/index.mjs';
import { appearances, modules } from '../../src/ws14-trust/fixtures.mjs';

const render = (module, appearance = appearances[0]) =>
  renderWs14Module(module, { ...appearance, scopeKey: 'site:sample' });

test('six isolated components pass document safety checks in both presets', () => {
  assert.ok(validateModuleRegistry(WS14_MODULE_REGISTRY).ok);
  assert.equal(modules.length, 6);
  assert.deepEqual(modules.map(m => m.id), WS14_VARIANT_IDS);
  for (const appearance of appearances) {
    const ids = new Set();
    for (const module of modules) {
      const result = render(module, appearance);
      assert.deepEqual(result, render(module, appearance));
      const { html, css, instanceId } = result;
      ids.add(instanceId);
      assert.ok(css.includes('[data-lo-scope="' + instanceId + '"] .lo-grid'));
      const document = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<meta name="description" content="Samples"><title>Samples</title><style>' + css +
        '</style></head><body><header><h1>Samples</h1></header><main>' + html +
        '</main><footer></footer></body></html>';
      assert.deepEqual(validateRenderedHtml(document, { requireCsp: false }).errors, []);
      assert.doesNotMatch(html, /<a\b|<img|<script|https?:/);
      for (const item of module.props.items) {
        if (item.alt) assert.ok(html.includes('aria-label="' + item.alt + '"'));
      }
    }
    assert.equal(ids.size, 6);
  }
});

test('invalid rights, missing alt and substituted media fail before recording any frame', () => {
  for (const module of modules.filter(m => m.props.items[0].rights)) {
    for (const invalid of [{ rights: 'expired' }, { rights: undefined }, { alt: ' ' }, { src: 'https://example.org' }]) {
      const props = structuredClone(module.props);
      Object.assign(props.items.at(-1), invalid);
      let calls = 0;
      assert.throws(() => WS14_RENDERERS[module.id]({ props, media: () => calls++ }), /Invalid/);
      assert.equal(calls, 0);
    }
  }
});

test('optional frames require both alt and rights before any media call', () => {
  for (const id of ['trust.credentials', 'projects.progress-cards']) {
    const module = modules.find(m => m.id === id);
    const [item] = module.props.items;
    const valid = { ...item, alt: 'Issuer seal', rights: 'owned' };
    const dispatch = items => {
      const calls = [];
      let error = null;
      try {
        WS14_RENDERERS[id]({ props: { items }, media: frame => (calls.push(frame), '') });
      } catch (caught) {
        error = caught;
      }
      return { calls, error };
    };
    for (const extra of [
      { alt: 'Issuer seal' }, { alt: 'Issuer seal', rights: undefined }, { alt: 'Issuer seal', rights: 'expired' },
      { rights: 'owned' }, { alt: '', rights: 'owned' }, { alt: ' ', rights: 'owned' }
    ]) {
      // A valid leading frame must not be dispatched when a later item is refused.
      for (const items of [[{ ...item, ...extra }], [valid, { ...item, ...extra }]]) {
        const { calls, error } = dispatch(items);
        assert.match(String(error), /Invalid/, id + ' ' + JSON.stringify(items));
        assert.equal(calls.length, 0);
        assert.throws(() => render({ id, props: { items } }), /Invalid/);
      }
    }
    for (const rights of ['owned', 'licensed', 'permission-granted']) {
      const items = [{ ...valid, rights }];
      assert.deepEqual(dispatch(items), { calls: [{ alt: 'Issuer seal' }], error: null });
      assert.ok(render({ id, props: { items } }).html.includes('aria-label="Issuer seal"'));
    }
    assert.deepEqual(dispatch([item]), { calls: [], error: null });
    const textOnly = render(module).html;
    assert.ok(textOnly.includes(item.title));
    assert.doesNotMatch(textOnly, /role="region"/);
  }
});

test('closed collections reject missing proof, excess items and injected markup', () => {
  for (const module of modules) {
    const item = module.props.items[0];
    for (const items of [[], Array(9).fill(item), [{ ...item, extra: 'claim' }]]) {
      assert.throws(() => render({ ...module, props: { items } }));
    }
    assert.throws(() => render({ ...module, props: { ...module.props, heading: '<script>' } }));
  }
  assert.throws(() => render({ ...modules[3], props: { items: modules[3].props.items.slice(0, 1) } }));
  assert.throws(() => render({ ...modules[1], props: { items: [{ title: 'Record' }] } }));
});

test('metric precision and source survive escaping, progress is categorical', () => {
  const metric = { value: '0.0040', label: 'Sample', source: 'A & B' };
  const { html } = render({ ...modules[2], props: { items: [metric] } });
  assert.ok(html.includes('0.0040') && html.includes('A &amp; B'));
  for (const progressState of ['planned', 'in-progress', 'paused', 'complete']) {
    const item = { title: 'Study', statusLabel: 'Sample status', progressState };
    const result = render({ ...modules[5], props: { items: [item] } });
    assert.ok(result.html.includes(progressState) && result.html.includes(item.statusLabel));
    assert.doesNotMatch(result.html, /%|animation/);
  }
  assert.throws(() => render({ ...modules[5], props: { items: [{ ...modules[5].props.items[0], progressState: 'half' }] } }));
});

test('local schemas match the WS11 plan exactly', async () => {
  const { WS11_PLANNED_VARIANTS } = await import('../../src/ws11-confirm/variants.mjs');
  const { WS14_SCHEMAS } = await import('../../src/ws14-trust/index.mjs');
  const planned = WS11_PLANNED_VARIANTS.filter(p => p.streamId === 'WS14');
  assert.deepEqual(WS14_SCHEMAS.map(p => [p.id, p.fields]), planned.map(p => [p.id, p.fields]));
});
