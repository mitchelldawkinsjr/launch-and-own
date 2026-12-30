#!/usr/bin/env node
// WS15 runnable demo adapter (Node-only, M3 hub #313, work thread #359).
// Validates the WS15 module and site fixtures, composes both fixture sites
// (fieldnote without an adapter and signal with an approved adapter),
// optionally writes static output to a new --out directory, and prints
// deterministic JSON evidence. Offline; no provider calls or callbacks.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ws15 from './index.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const FIXTURE_DIR = join(ROOT, 'packages/site-spec/test/ws15-conversion/fixtures');
const readJson = async name => JSON.parse(await readFile(join(FIXTURE_DIR, name), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));

async function writeBundle(outDir, files, manifest) {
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
    throw new Error('Usage: node packages/site-spec/src/ws15-conversion/demo.mjs [--out <new-dir>]');
  }
  return argv[1];
}

const outDir = parseOut(process.argv.slice(2));
const fieldnote = await readJson('site-spec-ws15.fieldnote.json');
const signal = await readJson('site-spec-ws15.signal.json');
const moduleFixtures = await readJson('module-fixtures.json');
const contactForm = await readJson('contact-form.json');

const fixtureValidation = ws15.validateWs15ModuleFixtures(moduleFixtures);
const counts = ws15.fixtureCaseCounts(moduleFixtures);
const fieldnoteValidation = ws15.validateWs15Spec(fieldnote, { scopeKey: 'site:alder-rye' });
const signalValidation = ws15.validateWs15Spec(signal, { scopeKey: 'site:northline', contactForm });
const fieldnoteBundle = ws15.composeWs15Site(fieldnote, { scopeKey: 'site:alder-rye' });
const fieldnoteAgain = ws15.composeWs15Site(fieldnote, { scopeKey: 'site:alder-rye' });
const signalBundle = ws15.composeWs15Site(signal, { scopeKey: 'site:northline', contactForm });
const withOrigin = ws15.composeWs15Site(signal, {
  scopeKey: 'site:northline',
  contactForm,
  origin: 'https://northline.example'
});

const fieldnoteHtml = fieldnoteBundle.renderResult.pages[0].html;
const signalPages = signalBundle.renderResult.pages;
const contactHtml = signalPages.find(page => page.path === 'public/contact/index.html')?.html ?? '';
const indexHtml = signalPages.find(page => page.path === 'public/index.html')?.html ?? '';

const unknownModule = clone(fieldnote);
unknownModule.modules.splice(2, 0, { id: 'pricing.auto' });
const unknownValidation = ws15.validateWs15Spec(unknownModule, { scopeKey: 'site:alder-rye' });

const unsafePrice = clone(fieldnote);
unsafePrice.modules.find(entry => entry.id === 'pricing.plan-grid').props.plans[0].price = '<script>alert(1)</script>';
const unsafeValidation = ws15.validateWs15Spec(unsafePrice, { scopeKey: 'site:alder-rye' });

const missingTerms = clone(fieldnote);
delete missingTerms.modules.find(entry => entry.id === 'pricing.plan-grid').props.plans[0].terms;
const missingTermsValidation = ws15.validateWs15Spec(missingTerms, { scopeKey: 'site:alder-rye' });

const builtinProps = clone(fieldnote);
builtinProps.modules[1].props = { heading: 'Not allowed on built-ins' };
const builtinPropsValidation = ws15.validateWs15Spec(builtinProps, { scopeKey: 'site:alder-rye' });

let adapterCallbackCalls = 0;
const malformedAdapter = {
  workerUrl: 'https://demo-form.acct.workers.dev',
  sitekey: 'sitekey-12345678',
  onSubmit: () => { adapterCallbackCalls += 1; }
};
const malformedAdapterValidation = ws15.validateWs15Spec(signal, {
  scopeKey: 'site:northline',
  contactForm: malformedAdapter
});
const unapprovedAdapterValidation = ws15.validateWs15Spec(signal, {
  scopeKey: 'site:northline',
  contactForm: {
    workerUrl: 'https://forms.example.com',
    sitekey: 'sitekey-12345678'
  }
});
const contactFormFixture = {
  workerUrl: 'https://demo-form.acct.workers.dev',
  sitekey: 'sitekey-12345678'
};

const checks = {
  moduleFixturesValid: fixtureValidation.ok &&
    ws15.WS15_MODULE_IDS.every(id => (counts[id] ?? 0) >= 2),
  fieldnoteValid: fieldnoteValidation.ok,
  signalValid: signalValidation.ok,
  fieldnoteComposed: fieldnoteBundle.ok &&
    fieldnoteBundle.renderResult.pages.length === 1 &&
    fieldnoteBundle.ws15.contactFormState === 'unavailable',
  signalComposed: signalBundle.ok &&
    signalBundle.renderResult.pages.length === 4 &&
    signalBundle.ws15.contactFormState === 'approved-adapter',
  deterministic: JSON.stringify(fieldnoteBundle) === JSON.stringify(fieldnoteAgain),
  originSeo: withOrigin.seo.origin === 'https://northline.example' &&
    withOrigin.files.some(file => file.localPath === 'sitemap.xml') &&
    withOrigin.files.some(file => file.localPath === 'robots.txt'),
  accessibleMarkup: fieldnoteHtml.includes('aria-label="Testimonial quotes"') &&
    fieldnoteHtml.includes('>Previous quote</a>') &&
    fieldnoteHtml.includes('>Next quote</a>') &&
    fieldnoteHtml.includes('Featured plan') &&
    fieldnoteHtml.includes('>Email us</a>') &&
    fieldnoteHtml.includes('The online contact form is currently unavailable.') &&
    !fieldnoteHtml.includes('<form') &&
    !/message sent|thank you|success|submitted/i.test(fieldnoteHtml) &&
    fieldnoteHtml.includes('@media (prefers-reduced-motion: reduce)') &&
    !/autoplay|animation\s*:|@keyframes/i.test(fieldnoteHtml) &&
    indexHtml.includes('aria-current="page">Home</a>') &&
    !indexHtml.includes('<form'),
  approvedAdapterForm: contactHtml.includes('action="https://demo-form.acct.workers.dev/submit" method="post"') &&
    contactHtml.includes('data-sitekey="sitekey-12345678"') &&
    contactHtml.includes('https://challenges.cloudflare.com/turnstile/v0/api.js') &&
    contactHtml.includes('form-action https://demo-form.acct.workers.dev') &&
    contactHtml.includes('for="lo-name"') &&
    contactHtml.includes('for="lo-email"') &&
    contactHtml.includes('for="lo-message"') &&
    !/message sent|thank you|success|submitted/i.test(contactHtml),
  noScopeKeyLeak: !JSON.stringify(fieldnoteBundle).includes('site:alder-rye') &&
    !JSON.stringify(signalBundle).includes('site:northline'),
  refusedAdapters: !malformedAdapterValidation.ok &&
    malformedAdapterValidation.errors.some(error => error.code === 'unknown_contact_form_field') &&
    adapterCallbackCalls === 0 &&
    !unapprovedAdapterValidation.ok &&
    unapprovedAdapterValidation.errors.some(error => error.code === 'invalid_worker_url'),
  refusals: !unknownValidation.ok &&
    unknownValidation.errors.some(error => error.code === 'unknown_module_id') &&
    !unsafeValidation.ok &&
    !missingTermsValidation.ok &&
    missingTermsValidation.errors.some(error => error.code === 'terms_required') &&
    !builtinPropsValidation.ok &&
    builtinPropsValidation.errors.some(error => error.code === 'props_not_allowed_for_builtin')
};
const ok = Object.values(checks).every(Boolean);

const evidence = {
  schema: 'launch-and-own/ws15-demo',
  version: 1,
  ok,
  checks,
  registry: ws15.ws15RegistrySummary(),
  fixtureCounts: counts,
  contactFormFixture,
  fieldnote: {
    ok: fieldnoteBundle.ok,
    mode: fieldnoteBundle.mode,
    contactFormState: fieldnoteBundle.ws15.contactFormState,
    moduleCount: fieldnoteBundle.summary.moduleCount,
    pageCount: fieldnoteBundle.summary.pageCount,
    approvalDigest: fieldnoteBundle.summary.approvalDigest,
    specDigest: fieldnoteBundle.summary.specDigest,
    files: fieldnoteBundle.files.map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }))
  },
  signal: {
    ok: signalBundle.ok,
    mode: signalBundle.mode,
    contactFormState: signalBundle.ws15.contactFormState,
    moduleCount: signalBundle.summary.moduleCount,
    pageCount: signalBundle.summary.pageCount,
    approvalDigest: signalBundle.summary.approvalDigest,
    specDigest: signalBundle.summary.specDigest,
    originFiles: withOrigin.files.filter(file => file.kind !== 'page').map(file => file.path),
    files: signalBundle.files.map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }))
  },
  refusals: {
    unknownModule: unknownValidation.errors.map(error => error.code),
    unsafePrice: unsafeValidation.errors.map(error => error.code),
    missingTerms: missingTermsValidation.errors.map(error => error.code),
    builtinProps: builtinPropsValidation.errors.map(error => error.code),
    malformedAdapter: malformedAdapterValidation.errors.map(error => error.code),
    unapprovedAdapter: unapprovedAdapterValidation.errors.map(error => error.code)
  }
};

if (outDir) {
  const root = resolve(outDir);
  await mkdir(root);
  const fieldnoteOut = join(root, 'fieldnote');
  const signalOut = join(root, 'signal');
  await mkdir(fieldnoteOut);
  await mkdir(signalOut);
  await writeBundle(fieldnoteOut, fieldnoteBundle.files, fieldnoteBundle.exportManifest);
  await writeBundle(signalOut, withOrigin.files, withOrigin.exportManifest);
  await writeFile(join(root, 'demo-summary.json'), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  evidence.outputDirectory = root;
}

console.log(JSON.stringify(evidence, null, 2));
if (!ok) process.exitCode = 1;
