// WS29 static inert refusal. The site-spec CI job installs no dependencies, so
// the live browser checks are in tests/ws29-browser.spec.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { auditMarkupA11y } from '../../src/ws29-integration/index.js';
import { buildWs29Pages } from './browser-check.mjs';

const inertHeader = entry => ({ ...entry, html: entry.html.replace('<header', '<header inert') });

test('static audit refuses an inert header and ignores the word inside a value', () => {
  for (const entry of buildWs29Pages()) {
    const options = { responsiveNav: entry.responsiveNav };
    assert.equal(auditMarkupA11y(entry.html, options).ok, true, entry.label);
    const mutated = inertHeader(entry);
    assert.notEqual(mutated.html, entry.html, entry.label);
    assert.ok(auditMarkupA11y(mutated.html, options).failures.includes('inert_forbidden'), entry.label);
    const quoted = entry.html.replace('<header', '<header title="an inert gas"');
    assert.equal(auditMarkupA11y(quoted, options).ok, true, entry.label);
  }
});
