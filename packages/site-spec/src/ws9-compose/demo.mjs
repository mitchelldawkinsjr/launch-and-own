#!/usr/bin/env node
// WS9 runnable demo adapter (Node-only, M2 hub #313, work thread #335).
// Validates both proof sites, module examples and the fixtures, composes the
// proof sites deterministically, optionally writes static builds to a new
// --out directory, and prints structured JSON evidence. Offline; no provider
// calls, callbacks or network.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ws9 from './index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_DIR = join(ROOT, 'packages/site-spec/src/ws9-compose/fixtures');
const readJson = async name => JSON.parse(await readFile(join(FIXTURE_DIR, name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

const PROOFS = Object.freeze({
  nonprofit: {
    file: 'proof-nonprofit.json',
    scopeKey: 'site:ws9-nonprofit',
    origin: 'https://cedar-ring.example'
  },
  homeServices: {
    file: 'proof-home-services.json',
    scopeKey: 'site:ws9-home-services',
    origin: 'https://copper-latch.example'
  }
});

async function writeBundle(outDir, files, manifest) {
  await mkdir(outDir, { recursive: true });
  for (const file of files) {
    const destination = join(outDir, file.localPath);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.content, 'utf8');
  }
  await writeFile(join(outDir, 'design-export.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function parseOut(argv) {
  if (!Array.isArray(argv) || argv.length === 0) return null;
  if (argv.length !== 2 || argv[0] !== '--out' || argv[1].length === 0) {
    throw new Error('Usage: node packages/site-spec/src/ws9-compose/demo.mjs [--out <new-dir>]');
  }
  return argv[1];
}

const outDir = parseOut(process.argv.slice(2));
const nonprofit = await readJson(PROOFS.nonprofit.file);
const homeServices = await readJson(PROOFS.homeServices.file);
const storedExamples = await readJson('module-examples.json');
const generatedExamples = ws9.buildModuleExamples();

const examplesValidation = ws9.validateWs9ModuleExamples(generatedExamples);
const storedExamplesValidation = ws9.validateWs9ModuleExamples(storedExamples);
const nonprofitValidation = ws9.validateWs9Spec(nonprofit, { scopeKey: PROOFS.nonprofit.scopeKey });
const homeValidation = ws9.validateWs9Spec(homeServices, { scopeKey: PROOFS.homeServices.scopeKey });
const nonprofitBundle = ws9.composeWs9Site(nonprofit, {
  scopeKey: PROOFS.nonprofit.scopeKey,
  origin: PROOFS.nonprofit.origin
});
const nonprofitAgain = ws9.composeWs9Site(nonprofit, {
  scopeKey: PROOFS.nonprofit.scopeKey,
  origin: PROOFS.nonprofit.origin
});
const homeBundle = ws9.composeWs9Site(homeServices, {
  scopeKey: PROOFS.homeServices.scopeKey,
  origin: PROOFS.homeServices.origin
});

const nonprofitHtml = nonprofitBundle.renderResult.pages.map(page => page.html).join('\n');
const homeHtml = homeBundle.renderResult.pages.map(page => page.html).join('\n');
const allHtml = nonprofitHtml + '\n' + homeHtml;

const fakeContactCheck = (html, spec) => {
  const noEmailText = !/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}/.test(html);
  const noMailto = !/mailto:/i.test(html);
  const noTel = !/tel:/i.test(html);
  const noTestimonials = !spec.modules.some(entry => entry.id === 'testimonials.quote-grid');
  const safeFallback = html.includes('Contact details are available on request.');
  return noEmailText && noMailto && noTel && noTestimonials && safeFallback;
};

const unknownModule = clone(nonprofit);
unknownModule.modules.push({ id: 'carousel.auto' });
const unknownValidation = ws9.validateWs9Spec(unknownModule, { scopeKey: PROOFS.nonprofit.scopeKey });
const outsideScope = clone(nonprofit);
outsideScope.modules.splice(1, 0, { id: 'header.bar', page: 'all' });
const outsideValidation = ws9.validateWs9Spec(outsideScope, { scopeKey: PROOFS.nonprofit.scopeKey });
const unsafeProps = clone(nonprofit);
unsafeProps.modules[5].props.items[0].question = '<script>alert(1)</script>';
const unsafeValidation = ws9.validateWs9Spec(unsafeProps, { scopeKey: PROOFS.nonprofit.scopeKey });
const badBrand = clone(nonprofit);
badBrand.branding.accent = '#ffffff';
badBrand.branding.accentForeground = '#ffffff';
const badBrandValidation = ws9.validateWs9Spec(badBrand, { scopeKey: PROOFS.nonprofit.scopeKey });

const moduleCountsEqual = ids => ids.length === ws9.WS9_SUPPORTED_MODULE_IDS.length;
const checks = {
  moduleExamplesValid: examplesValidation.ok && storedExamplesValidation.ok &&
    JSON.stringify(storedExamples) === JSON.stringify(generatedExamples),
  variantsCovered: moduleCountsEqual(generatedExamples.variants.map(entry => entry.moduleId)),
  proofsValid: nonprofitValidation.ok && homeValidation.ok,
  proofsComposed: nonprofitBundle.ok && homeBundle.ok &&
    nonprofitBundle.renderResult.pages.length === 1 &&
    homeBundle.renderResult.pages.length === 4,
  deterministic: JSON.stringify(nonprofitBundle) === JSON.stringify(nonprofitAgain),
  sameComponents: ws9.WS9_PROOF_POLICY.requiredSharedComponents.every(id =>
    nonprofitBundle.composition.usedOriginalVariants.includes(id) &&
    homeBundle.composition.usedOriginalVariants.includes(id)
  ),
  repeatedInstances: nonprofitBundle.composition.repeatedInstances.some(entry => entry.moduleId === 'faq.accordion') &&
    homeBundle.composition.repeatedInstances.some(entry => entry.moduleId === 'gallery.grid'),
  omittedTestimonials: nonprofitBundle.composition.omittedOriginalVariants.includes('testimonials.quote-grid') &&
    homeBundle.composition.omittedOriginalVariants.includes('testimonials.quote-grid'),
  distinctBrands: nonprofitBundle.preset !== homeBundle.preset &&
    nonprofitBundle.colorMode !== homeBundle.colorMode &&
    nonprofitBundle.density !== homeBundle.density &&
    JSON.stringify(nonprofitBundle.branding) !== JSON.stringify(homeBundle.branding) &&
    nonprofitHtml !== homeHtml,
  noFakeContactOrTestimonials: fakeContactCheck(nonprofitHtml, nonprofit) && fakeContactCheck(homeHtml, homeServices),
  noScriptsOrImages: !/<script\b|<img\b|<picture\b|<link\b|url\s*\(/i.test(allHtml.replace(/<link rel="stylesheet" href="(?:\.\.\/){0,2}site\.css" integrity="sha256-[A-Za-z0-9+/]{43}=">/g, '')),
  accessibleCss: [nonprofitBundle, homeBundle].every(({ renderResult }) =>
    renderResult.stylesheet.content.includes('@media (prefers-reduced-motion: reduce)') &&
    renderResult.stylesheet.content.includes(':focus-visible') &&
    renderResult.stylesheet.content.includes('@media (max-width: 640px)') &&
    renderResult.stylesheet.content.includes('@media (min-width: 720px)') &&
    renderResult.stylesheet.content.includes('@media (min-width: 1024px)')),
  originSeo: nonprofitBundle.files.some(file => file.localPath === 'sitemap.xml') &&
    nonprofitBundle.files.some(file => file.localPath === 'robots.txt') &&
    homeBundle.files.some(file => file.localPath === 'sitemap.xml') &&
    homeBundle.files.some(file => file.localPath === 'robots.txt'),
  noScopeKeyLeak: !JSON.stringify(nonprofitBundle).includes(PROOFS.nonprofit.scopeKey) &&
    !JSON.stringify(homeBundle).includes(PROOFS.homeServices.scopeKey),
  refusals: !unknownValidation.ok &&
    unknownValidation.errors.some(error => error.code === 'unknown_module_id') &&
    !outsideValidation.ok &&
    outsideValidation.errors.some(error => error.code === 'module_outside_ws9_scope') &&
    !unsafeValidation.ok &&
    !badBrandValidation.ok
};
const ok = Object.values(checks).every(Boolean);

const evidence = {
  schema: 'launch-and-own/ws9-demo',
  version: 1,
  ok,
  checks,
  registry: ws9.ws9RegistrySummary(),
  examples: {
    variantCount: generatedExamples.variantCount,
    variantIds: generatedExamples.variantIds,
    matchesStoredFixture: JSON.stringify(storedExamples) === JSON.stringify(generatedExamples)
  },
  proofs: {
    nonprofit: {
      ok: nonprofitBundle.ok,
      mode: nonprofitBundle.mode,
      preset: nonprofitBundle.preset,
      colorMode: nonprofitBundle.colorMode,
      density: nonprofitBundle.density,
      branding: nonprofitBundle.branding,
      moduleOrder: nonprofitBundle.composition.moduleOrder,
      repeatedModuleIds: nonprofitBundle.composition.repeatedModuleIds,
      omittedOriginalVariants: nonprofitBundle.composition.omittedOriginalVariants,
      pageCount: nonprofitBundle.summary.pageCount,
      moduleCount: nonprofitBundle.summary.moduleCount,
      localAssetCount: nonprofitBundle.summary.localAssetCount,
      approvalDigest: nonprofitBundle.summary.approvalDigest,
      specDigest: nonprofitBundle.summary.specDigest,
      files: nonprofitBundle.files.map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }))
    },
    homeServices: {
      ok: homeBundle.ok,
      mode: homeBundle.mode,
      preset: homeBundle.preset,
      colorMode: homeBundle.colorMode,
      density: homeBundle.density,
      branding: homeBundle.branding,
      moduleOrder: homeBundle.composition.moduleOrder,
      repeatedModuleIds: homeBundle.composition.repeatedModuleIds,
      omittedOriginalVariants: homeBundle.composition.omittedOriginalVariants,
      pageCount: homeBundle.summary.pageCount,
      moduleCount: homeBundle.summary.moduleCount,
      localAssetCount: homeBundle.summary.localAssetCount,
      approvalDigest: homeBundle.summary.approvalDigest,
      specDigest: homeBundle.summary.specDigest,
      files: homeBundle.files.map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }))
    }
  },
  refusals: {
    unknownModule: unknownValidation.errors.map(error => error.code),
    outsideScope: outsideValidation.errors.map(error => error.code),
    unsafeProps: unsafeValidation.errors.map(error => error.code),
    badBrand: badBrandValidation.errors.map(error => error.code)
  }
};

if (outDir) {
  const root = resolve(outDir);
  await mkdir(root);
  const nonprofitOut = join(root, 'nonprofit');
  const homeOut = join(root, 'home-services');
  await mkdir(nonprofitOut);
  await mkdir(homeOut);
  await writeBundle(nonprofitOut, nonprofitBundle.files, nonprofitBundle.exportManifest);
  await writeBundle(homeOut, homeBundle.files, homeBundle.exportManifest);
  await writeFile(join(root, 'module-examples.json'), JSON.stringify(generatedExamples, null, 2) + '\n', 'utf8');
  await writeFile(join(root, 'demo-summary.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  evidence.outputDirectory = root;
}

console.log(JSON.stringify(evidence, null, 2));
if (!ok) process.exitCode = 1;
