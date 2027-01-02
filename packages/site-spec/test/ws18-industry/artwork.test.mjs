// WS18 demo media must be real locally rendered artwork with rights the
// repository can substantiate.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import * as ws18 from '../../src/ws18-industry/index.mjs';

const SOURCE = new URL('../../src/ws18-industry/', import.meta.url);
const read = preset => JSON.parse(readFileSync(new URL(preset.fixture, SOURCE), 'utf8'));
const compose = (preset, spec, options = {}) =>
  ws18.composeWs18Site(spec, { scopeKey: preset.scopeKey, origin: preset.origin, ...options });

test('every demo media frame is painted by original artwork with verifiable provenance', () => {
  const digests = new Set();
  for (const preset of ws18.WS18_INDUSTRY_PRESETS) {
    const spec = read(preset);
    const bundle = compose(preset, spec);
    const html = bundle.renderResult.pages.map(page => page.html).join('\n');
    const frames = html.match(/<div class="lo-panel" role="region"/g).length;
    assert.equal(bundle.assetRights.count, frames, preset.id + ' rights report covers every frame');
    assert.equal(bundle.assetRights.ownedCount, frames);

    const artwork = bundle.assetRights.artwork;
    assert.equal(artwork.rights, 'owned');
    assert.equal(artwork.source, 'packages/site-spec/design-system/primitives.mjs');
    assert.equal(createHash('sha256').update(artwork.css).digest('hex'), artwork.sha256);
    assert.match(artwork.css, /gradient\(/);
    for (const page of bundle.renderResult.pages) {
      // The CSS is scoped per page root, so compare with the scope id normalised.
      const normalised = bundle.renderResult.stylesheet.content.replace(/data-lo-scope="lo-[a-f0-9]{12}"/g, 'data-lo-scope="SCOPE"');
      assert.ok(normalised.includes(artwork.css), preset.id + ' emits the reported artwork on ' + page.path);
    }
    digests.add(artwork.sha256);
    assert.doesNotMatch(html + JSON.stringify(spec), /licensed/i, preset.id + ' makes no licensing claim');
  }
  assert.equal(digests.size, ws18.WS18_INDUSTRY_PRESETS.length, 'each industry has distinct artwork');
});

test('a rights claim the demo artwork cannot back is refused before any renderer runs', () => {
  const claims = [
    ['nonprofit', 'trust.logo-strip', props => { props.items[0].rights = 'licensed'; }],
    ['professional-services', 'team.featured-person', props => { props.rights = 'permission-granted'; }]
  ];
  for (const [industry, moduleId, mutate] of claims) {
    const preset = ws18.WS18_PRESET_BY_ID[industry];
    const spec = read(preset);
    mutate(spec.modules.find(entry => entry.id === moduleId).props);
    let calls = 0;
    assert.throws(
      () => compose(preset, spec, { renderers: { 'hero.split': () => { calls += 1; } } }),
      error => error.errors.some(entry => entry.code === 'unsupported_media_rights')
    );
    assert.equal(calls, 0);
  }
});
