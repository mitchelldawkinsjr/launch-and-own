#!/usr/bin/env node
// Runnable WS4 design-system demonstration.
//
// Renders the two original presets in light and dark modes plus a branded
// appearance, optionally writes the static preview HTML files, and prints a
// JSON evidence summary. Uses Node built-ins only here in the demo adapter;
// the design-system modules under this directory stay pure ESM.

import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  BREAKPOINTS,
  evaluateAppearanceContrast,
  renderPreview,
  resolveAppearance
} from './index.mjs';

const args = process.argv.slice(2);
let outDir = null;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--out') {
    outDir = args[index + 1];
    index += 1;
  } else if (args[index].startsWith('--out=')) {
    outDir = args[index].slice('--out='.length);
  }
}

const cases = [
  {
    file: 'fieldnote-light.html',
    preset: 'fieldnote',
    colorMode: 'light',
    density: 'comfortable'
  },
  {
    file: 'fieldnote-dark.html',
    preset: 'fieldnote',
    colorMode: 'dark',
    density: 'comfortable'
  },
  {
    file: 'signal-dark.html',
    preset: 'signal',
    colorMode: 'dark',
    density: 'compact'
  },
  {
    file: 'signal-light.html',
    preset: 'signal',
    colorMode: 'light',
    density: 'compact'
  },
  {
    file: 'fieldnote-branded-light.html',
    preset: 'fieldnote',
    colorMode: 'light',
    density: 'comfortable',
    branding: {
      name: 'Harbor & Pine',
      accent: '#235c4a',
      accentForeground: '#ffffff',
      focusRing: '#1d4f7a'
    }
  }
];

const resolvedOut = outDir ? resolve(outDir) : null;
if (resolvedOut) await mkdir(resolvedOut, { recursive: true });

const records = [];
for (const entry of cases) {
  const config = {
    preset: entry.preset,
    colorMode: entry.colorMode,
    density: entry.density,
    branding: entry.branding
  };
  const appearance = resolveAppearance(config);
  const contrast = evaluateAppearanceContrast(appearance);
  const html = renderPreview({
    ...config,
    scopeKey: 'site:ws4-demo-' + entry.file.replace('.html', '')
  });
  const bytes = Buffer.byteLength(html, 'utf8');
  if (resolvedOut) {
    await writeFile(resolve(resolvedOut, entry.file), html, 'utf8');
  }
  records.push({
    file: entry.file,
    preset: appearance.preset,
    colorMode: appearance.colorMode,
    density: appearance.density,
    brandName: appearance.brandName,
    htmlBytes: bytes,
    contrastPasses: contrast.passes,
    contrastPairs: contrast.pairs.length,
    scopedStyleBlocks: (html.match(/<style>/g) ?? []).length
  });
}

const summary = {
  schema: 'launch-and-own/design-system-demo',
  version: 1,
  outDir: resolvedOut,
  breakpoints: BREAKPOINTS,
  previews: records
};
process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
