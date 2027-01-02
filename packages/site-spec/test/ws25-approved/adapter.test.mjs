// WS25 approved offline adapter tests (M5 hub #313, work thread #399).
// Proves manual configuration works without AI, optional AI reuses the existing
// site/draft-site.mjs provider abstraction and treats output as untrusted,
// schema validation and explicit errors hold, callbacks/providers are never
// invoked on refusal, and existing one-page/ZIP boundaries stay byte-exact.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ws25 from '../../src/ws25-approved/index.js';
import * as ws23 from '../../src/ws23-verify/index.js';
import * as ws24 from '../../src/ws24-security/index.js';
import {
  validateSiteSpec,
  createModuleRegistry,
  DEFAULT_MODULE_REGISTRY
} from '../../src/ws5-implement/index.mjs';
import { composeSite } from '../../src/ws6-implement/index.mjs';
import {
  normalizeSite,
  renderSite
} from '../../../../site/render-site.mjs';
import { SITE_DRAFT_SCHEMA } from '../../../../site/draft-site.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const enabledConfig = Object.freeze({
  ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
  enabled: true
});
const model = '@cf/meta/llama-3.1-8b-instruct';

const baseBrief = Object.freeze({
  name: 'Willow Studio',
  description: 'Willow Studio provides family portraits, event photography, and photo retouching in our local community.',
  tagline: 'Thoughtful moments, beautifully photographed',
  about: 'Willow Studio offers family portraits, event photography, and retouching.',
  services: ['Family portraits', 'Event photography', 'Photo retouching'],
  contactEmail: 'hello@willow.example',
  theme: 'forest'
});

const aiExample = Object.freeze({
  tagline: 'Thoughtful moments, beautifully photographed',
  about: 'Willow Studio offers family portraits and event photography.',
  services: ['Family portraits', 'Event photography']
});

function aiEnv(run) {
  return { AI: { run }, SITE_AI_MODEL: model };
}

test('manual configuration adapts an onboarding brief without AI and validates against the module registry', async () => {
  const manual = ws25.adaptManualBriefToSiteSpec(baseBrief, { config: enabledConfig });
  const asyncManual = await ws25.adaptBriefToSiteSpec(baseBrief, { config: enabledConfig });

  assert.deepEqual(manual, asyncManual);
  assert.equal(manual.schema, ws25.WS25_ADAPTER_SCHEMA);
  assert.equal(manual.version, ws25.WS25_ADAPTER_VERSION);
  assert.equal(manual.adapter, 'native-site-spec');
  assert.equal(manual.approvedScope, ws25.WS25_APPROVED_SCOPE);
  assert.equal(manual.mode, 'manual');
  assert.equal(manual.aiRequested, false);
  assert.equal(manual.aiUsed, false);
  assert.equal(manual.importedZipSeparate, true);
  assert.equal(manual.spec.version, 2);
  assert.equal(manual.spec.name, 'Willow Studio');
  assert.equal(manual.spec.preset, 'fieldnote');
  assert.equal(manual.spec.colorMode, 'light');
  assert.equal(manual.spec.density, 'comfortable');
  assert.equal(manual.spec.layout, 'single-page');
  assert.deepEqual(manual.spec.services, [...baseBrief.services]);
  assert.equal(manual.spec.contactEmail, 'hello@willow.example');
  assert.deepEqual(manual.spec.modules.map(entry => entry.id), [
    'header.centered', 'hero.editorial', 'services.stack', 'about.prose', 'contact.direct', 'footer.minimal'
  ]);
  assert.equal(manual.validation.ok, true);
  assert.equal(manual.validation.registryId, 'launch-and-own/default-registry');
  assert.equal(manual.validation.registryDigest, DEFAULT_MODULE_REGISTRY.digest);
  assert.equal(Object.isFrozen(manual), true);
  assert.equal(Object.isFrozen(manual.spec), true);

  const validation = validateSiteSpec(manual.spec, { registry: DEFAULT_MODULE_REGISTRY });
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.equal(validation.mode, 'typed-validated');
  const composed = composeSite(manual.spec, {
    registry: DEFAULT_MODULE_REGISTRY,
    scopeKey: 'site:ws25-test-manual'
  });
  assert.equal(composed.files.length, 2);
  assert.match(composed.files[0].content, /Willow Studio/);

  // Deterministic output and digest binding.
  const again = await ws25.adaptBriefToSiteSpec(baseBrief, { config: enabledConfig });
  assert.equal(again.specDigest, manual.specDigest);
  assert.equal(again.specJson, manual.specJson);
  assert.equal(manual.specDigest, createHash('sha256').update(manual.specJson).digest('hex'));
});

test('manual configuration accepts legacy theme fields, newline services, explicit config and defaults without AI', async () => {
  const sunset = await ws25.adaptBriefToSiteSpec({
    ...baseBrief,
    theme: 'sunset',
    services: 'Family portraits\n\nEvent photography\n'
  }, { config: enabledConfig });
  assert.equal(sunset.preset, 'fieldnote');
  assert.equal(sunset.colorMode, 'dark');
  assert.deepEqual(sunset.spec.services, ['Family portraits', 'Event photography']);

  const explicit = await ws25.adaptBriefToSiteSpec({
    name: 'Signal Works',
    services: ['Audits'],
    preset: 'signal',
    colorMode: 'light',
    density: 'compact',
    modules: [
      { id: 'header.bar' },
      { id: 'hero.split' },
      { id: 'services.grid' },
      { id: 'about.split' },
      { id: 'contact.direct' },
      { id: 'footer.columns' }
    ]
  }, { config: enabledConfig });
  assert.equal(explicit.preset, 'signal');
  assert.equal(explicit.colorMode, 'light');
  assert.equal(explicit.density, 'compact');
  assert.equal(explicit.spec.modules.length, 6);
  assert.equal(validateSiteSpec(explicit.spec).ok, true);

  // Missing services omits the service module rather than inventing services.
  const noServices = await ws25.adaptBriefToSiteSpec({
    name: 'Quiet Studio',
    tagline: 'Small work, done carefully',
    about: 'Quiet Studio is a fictional solo practice.'
  }, { config: enabledConfig });
  assert.equal(noServices.spec.modules.some(entry => entry.id === 'services.stack'), false);
  assert.deepEqual(noServices.spec.services, []);
  assert.equal(validateSiteSpec(noServices.spec).ok, true);
  // Missing tagline/about use documented WS5 fallbacks (same as manual path).
  const minimal = await ws25.adaptBriefToSiteSpec({ name: 'Minimal Studio' }, { config: enabledConfig });
  assert.equal(Object.hasOwn(minimal.spec, 'tagline'), false);
  assert.equal(validateSiteSpec(minimal.spec).ok, true);
  const normalized = validateSiteSpec(minimal.spec);
  assert.match(normalized.normalized.tagline, /welcoming place/i);
});

test('AI drafting is optional, reuses the existing provider abstraction and never owns customer fields', async () => {
  const calls = [];
  const env = aiEnv(async (name, request) => {
    calls.push({ name, request });
    return {
      response: JSON.stringify({
        ...aiExample,
        name: 'Hijacked Name',
        theme: 'graphite',
        contactEmail: 'intruder@example.com',
        preset: 'signal',
        script: '<script>alert(1)</script>'
      })
    };
  });
  const breakdown = {
    name: 'Willow Studio',
    description: baseBrief.description,
    contactEmail: 'hello@willow.example',
    theme: 'forest',
    preset: 'fieldnote'
  };
  const result = await ws25.adaptBriefToSiteSpec(breakdown, {
    config: enabledConfig,
    useAi: true,
    env
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, model);
  assert.equal(calls[0].request.stream, false);
  assert.equal(calls[0].request.response_format.type, 'json_schema');
  assert.deepEqual(calls[0].request.response_format.json_schema, SITE_DRAFT_SCHEMA);
  assert.match(calls[0].request.messages[1].content, /Willow Studio/);
  assert.match(calls[0].request.messages[1].content, /family portraits/);
  assert.equal(calls[0].request.messages[1].content.includes('hello@willow.example'), false);
  assert.equal(JSON.stringify(calls[0].request).includes('TOKEN_ENCRYPTION_KEY'), false);

  assert.equal(result.mode, 'ai-assisted');
  assert.equal(result.aiRequested, true);
  assert.equal(result.aiUsed, true);
  assert.equal(result.spec.name, 'Willow Studio');
  assert.equal(result.spec.contactEmail, 'hello@willow.example');
  assert.equal(result.spec.preset, 'fieldnote');
  assert.equal(result.spec.tagline, aiExample.tagline);
  assert.equal(result.spec.about, aiExample.about);
  assert.deepEqual(result.spec.services, [...aiExample.services]);
  assert.equal(JSON.stringify(result).includes('Hijacked'), false);
  assert.equal(JSON.stringify(result).includes('intruder@example.com'), false);
  assert.equal(JSON.stringify(result).includes('<script>'), false);
  assert.equal(validateSiteSpec(result.spec).ok, true);
});

test('manual copy always wins over AI and complete manual copy never calls the provider', async () => {
  let calls = 0;
  const env = aiEnv(async () => {
    calls += 1;
    return { response: aiExample };
  });
  const partial = await ws25.adaptBriefToSiteSpec({
    name: 'Willow Studio',
    description: baseBrief.description,
    tagline: 'Customer-written headline',
    contactEmail: 'hello@willow.example'
  }, { config: enabledConfig, useAi: true, env });
  assert.equal(calls, 1);
  assert.equal(partial.spec.tagline, 'Customer-written headline');
  assert.equal(partial.spec.about, aiExample.about);
  assert.deepEqual(partial.spec.services, [...aiExample.services]);

  calls = 0;
  const complete = await ws25.adaptBriefToSiteSpec(baseBrief, {
    config: enabledConfig,
    useAi: true,
    env
  });
  assert.equal(calls, 0);
  assert.equal(complete.mode, 'manual');
  assert.equal(complete.aiRequested, true);
  assert.equal(complete.aiUsed, false);
  assert.equal(complete.spec.tagline, baseBrief.tagline);

  // Complete manual copy works even if AI is requested and unconfigured.
  const offline = await ws25.adaptBriefToSiteSpec(baseBrief, {
    config: enabledConfig,
    useAi: true
  });
  assert.equal(offline.aiUsed, false);
  assert.equal(offline.mode, 'manual');

  const plan = ws25.describeBriefAdapterPlan({ name: 'Willow Studio' }, {
    config: enabledConfig,
    useAi: true
  });
  assert.equal(plan.willUseAi, true);
  assert.deepEqual([...plan.missingCopyFields], ['tagline', 'about', 'services']);
  assert.equal(ws25.describeBriefAdapterPlan(baseBrief, {
    config: enabledConfig,
    useAi: true
  }).willUseAi, false);
});

test('AI refusal and provider failures are explicit and never leak provider or model values', async () => {
  const breakdown = {
    name: 'Willow Studio',
    description: baseBrief.description,
    contactEmail: 'hello@willow.example'
  };
  let calls = 0;
  const counting = aiEnv(async () => {
    calls += 1;
    return { response: aiExample };
  });

  for (const options of [
    { config: enabledConfig, useAi: true },
    { config: enabledConfig, useAi: true, env: { AI: counting.AI } },
    { config: enabledConfig, useAi: true, env: { AI: counting.AI, SITE_AI_MODEL: 'malicious' } }
  ]) {
    await assert.rejects(
      () => ws25.adaptBriefToSiteSpec(breakdown, options),
      error => error instanceof ws25.Ws25AdapterError && error.code === 'ai_not_configured'
    );
  }
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec({ ...breakdown, description: 'too short' }, {
      config: enabledConfig,
      useAi: true,
      env: counting
    }),
    error => error.code === 'description_required_for_ai'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec({ name: 'Willow Studio' }, {
      config: enabledConfig,
      useAi: true,
      env: counting
    }),
    error => error.code === 'description_required_for_ai'
  );
  assert.equal(calls, 0);

  // Provider error detail never escapes.
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, {
      config: enabledConfig,
      useAi: true,
      env: aiEnv(async () => {
        throw new Error('provider private secret token cfat_' + 'a'.repeat(40));
      })
    }),
    error => {
      assert.equal(error.code, 'ai_provider_failed');
      assert.equal(error.message.includes('secret'), false);
      assert.equal(error.message.includes('cfat_'), false);
      return true;
    }
  );

  // Malformed, incomplete and overlong model results fail explicitly.
  for (const answer of [
    'this is not JSON',
    { response: { tagline: 'only tagline', about: 'missing services' } },
    { response: { ...aiExample, tagline: 'x'.repeat(141) } },
    { response: { ...aiExample, services: Array(7).fill('service') } },
    { response: null }
  ]) {
    await assert.rejects(
      () => ws25.adaptBriefToSiteSpec(breakdown, {
        config: enabledConfig,
        useAi: true,
        env: aiEnv(async () => answer)
      }),
      error => error.code === 'ai_provider_failed'
    );
  }

  // Untrusted model markup or credentials are refused before reaching a spec.
  for (const [changes, expected] of [
    [{ tagline: '<script>alert(1)</script>' }, 'unsafe_content'],
    [{ about: 'javascript:alert(1)' }, 'unsafe_content'],
    [{ services: ['<img src=x onerror=alert(1)>'] }, 'unsafe_content'],
    [{ about: 'token cfat_' + 'a'.repeat(40) }, 'secret_detected']
  ]) {
    await assert.rejects(
      () => ws25.adaptBriefToSiteSpec(breakdown, {
        config: enabledConfig,
        useAi: true,
        env: aiEnv(async () => ({ response: { ...aiExample, ...changes } }))
      }),
      error => {
        assert.equal(error.code, expected);
        assert.equal(error.message.includes('<script>'), false);
        assert.equal(error.message.includes('cfat_'), false);
        return true;
      }
    );
  }
});

test('refusals gate on opt-in scope, refuse callbacks without invoking them and never call the provider', async () => {
  let callbacks = 0;
  let providerCalls = 0;
  const env = aiEnv(async () => {
    providerCalls += 1;
    return { response: aiExample };
  });
  const breakdown = { name: 'Willow Studio', description: baseBrief.description };

  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, { useAi: true, env }),
    error => error.code === 'adapter_disabled'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, {
      config: { ...enabledConfig, enabled: false },
      useAi: true,
      env
    }),
    error => error.code === 'adapter_disabled'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, {
      config: { ...enabledConfig, source: 'imported-zip' }
    }),
    error => error.code === 'imported_zip_separate'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, { config: enabledConfig, source: 'imported-zip' }),
    error => error.code === 'imported_zip_separate'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec({ ...breakdown, source: 'imported-zip' }, { config: enabledConfig }),
    error => error.code === 'imported_zip_separate'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, {
      config: { ...enabledConfig, allowImportedZipConversion: true }
    }),
    error => error.code === 'imported_zip_conversion_refused'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, {
      config: { ...enabledConfig, callback: () => callbacks++ }
    }),
    error => error.code === 'callback_not_accepted'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec({ ...breakdown, tagline: () => callbacks++ }, {
      config: enabledConfig,
      useAi: true,
      env
    }),
    error => error.code === 'callback_not_accepted'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(breakdown, {
      config: enabledConfig,
      onDone: () => callbacks++
    }),
    error => error.code === 'callback_not_accepted'
  );
  assert.throws(
    () => ws25.adaptManualBriefToSiteSpec(breakdown, {
      config: enabledConfig,
      useAi: true,
      env
    }),
    error => error.code === 'ai_requires_async'
  );
  assert.equal(callbacks, 0);
  assert.equal(providerCalls, 0);
});

test('invalid brief, module selections, registry overrides and unsafe content produce explicit errors', async () => {
  let providerCalls = 0;
  const env = aiEnv(async () => {
    providerCalls += 1;
    return { response: aiExample };
  });

  const cases = [
    [undefined, 'brief_required'],
    ['not an object', 'invalid_brief'],
    [{ name: 'Willow Studio', extra: 'field' }, 'unknown_field'],
    [{ name: '' }, 'name_required'],
    [{ name: 'x'.repeat(81) }, 'name_too_long'],
    [{ name: 'Willow Studio', description: 'x'.repeat(1401) }, 'description_too_long'],
    [{ name: 'Willow Studio', tagline: 'x'.repeat(141) }, 'tagline_too_long'],
    [{ name: 'Willow Studio', about: 'x'.repeat(651) }, 'about_too_long'],
    [{ name: 'Willow Studio', services: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, 'services_too_many'],
    [{ name: 'Willow Studio', services: [''] }, 'service_empty'],
    [{ name: 'Willow Studio', services: ['x'.repeat(86)] }, 'service_too_long'],
    [{ name: 'Willow Studio', services: 42 }, 'services_invalid_type'],
    [{ name: 'Willow Studio', contactEmail: 'not-an-email' }, 'contact_email_invalid'],
    [{ name: 'Willow Studio', theme: 'neon' }, 'unknown_theme'],
    [{ name: 'Willow Studio', preset: 'fancy' }, 'unsupported_preset'],
    [{ name: 'Willow Studio', colorMode: 'sepia' }, 'unsupported_color_mode'],
    [{ name: 'Willow Studio', density: 'huge' }, 'unsupported_density'],
    [{ name: 'Willow Studio', layout: 'multi-page' }, 'unsupported_layout'],
    [{ name: 'Willow Studio', modules: 'header.centered' }, 'modules_invalid_type'],
    [{ name: 'Willow Studio', modules: [{ id: 'unknown.module' }] }, 'module_not_registered'],
    [{ name: 'Willow Studio', modules: [{ id: 'contact.form' }] }, 'module_not_approved'],
    [{ name: 'Willow Studio', modules: [{ id: 'header.centered', props: {} }] }, 'module_field_not_allowed']
  ];
  for (const [brief, code] of cases) {
    await assert.rejects(
      () => ws25.adaptBriefToSiteSpec(brief, { config: enabledConfig }),
      error => {
        assert.equal(error.code, code, JSON.stringify({ brief, code: error.code, errors: error.errors }));
        return true;
      }
    );
  }

  // Schema validation catches structural ordering/page errors explicitly.
  for (const modules of [
    [{ id: 'header.centered' }, { id: 'services.stack', page: 'about' }],
    [{ id: 'hero.editorial' }]
  ]) {
    await assert.rejects(
      () => ws25.adaptBriefToSiteSpec({ name: 'Willow Studio', modules }, { config: enabledConfig }),
      error => error instanceof ws25.Ws25AdapterError && error.errors.length > 0
    );
  }

  // Unsafe content and credentials are refused before any optional provider call.
  for (const [field, value, code] of [
    ['name', '<img src=x onerror=alert(1)>', 'unsafe_content'],
    ['tagline', 'javascript:alert(1)', 'unsafe_content'],
    ['about', 'Visit https://evil.example now', 'unsafe_content'],
    ['about', 'line\u0000break', 'unsafe_content'],
    ['services', ['<script>alert(1)</script>'], 'unsafe_content'],
    ['about', 'token ghp_' + 'a'.repeat(30), 'secret_detected'],
    ['about', 'cfat_' + 'a'.repeat(40), 'secret_detected'],
    ['about', 'api_key=hidden-value', 'secret_detected'],
    ['contactEmail', 'user@example.com<script>', 'contact_email_invalid']
  ]) {
    await assert.rejects(
      () => ws25.adaptBriefToSiteSpec({ ...baseBrief, [field]: value }, {
        config: enabledConfig,
        useAi: true,
        env
      }),
      error => {
        assert.equal(error.code, code, field + ': ' + error.code);
        if (typeof value === 'string' && value.length > 12) {
          assert.equal(error.message.includes(value), false);
        }
        return true;
      }
    );
  }

  // Unknown options and invalid useAi are explicit.
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(baseBrief, { config: enabledConfig, unknown: true }),
    error => error.code === 'unknown_option'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(baseBrief, { config: enabledConfig, useAi: 'yes' }),
    error => error.code === 'invalid_option'
  );

  // Only the reviewed default module registry is approved.
  const custom = createModuleRegistry(DEFAULT_MODULE_REGISTRY.modules, { id: 'custom-registry' });
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(baseBrief, { config: enabledConfig, registry: custom }),
    error => error.code === 'registry_not_approved'
  );
  await assert.rejects(
    () => ws25.adaptBriefToSiteSpec(baseBrief, { config: enabledConfig, registry: { invalid: true } }),
    error => error.code === 'invalid_registry'
  );
  assert.equal(providerCalls, 0);
});

test('adapted output stays inside the WS24 approved static scope and existing one-page/ZIP boundaries stay byte-exact', async () => {
  assert.equal(ws25.WS25_APPROVED_SCOPE, ws24.scope);
  const result = await ws25.adaptBriefToSiteSpec(baseBrief, { config: enabledConfig });
  const preview = ws24.review({
    session: { authenticated: true, tenantId: 't', userId: 'u' },
    site: { tenantId: 't', ownerId: 'u', id: 's', revision: '1' },
    config: enabledConfig
  }, result.specJson);
  assert.equal(preview.files.length, 2);
  assert.equal(preview.files[0].path, 'public/index.html');
  assert.equal(preview.plan.manifest[0].sha256, createHash('sha256').update(preview.files[0].content).digest('hex'));

  // Existing manual one-page renderer/draft/ZIP/export/preview/publication
  // files are recorded in WS23 and must remain byte-exact.
  for (const [path, expected] of Object.entries(ws23.WS23_BOUNDARY_DIGESTS)) {
    const actual = createHash('sha256').update(readFileSync(resolve(ROOT, path))).digest('hex');
    assert.equal(actual, expected, path + ' must stay unchanged');
  }
  const legacySite = normalizeSite(baseBrief);
  assert.equal(legacySite.name, 'Willow Studio');
  assert.match(renderSite(legacySite), /<title>Willow Studio \| Welcome<\/title>/);
});

const ws24Host = Object.freeze({
  session: { authenticated: true, tenantId: 't', userId: 'u' },
  site: { tenantId: 't', ownerId: 'u', id: 's', revision: '1' },
  config: enabledConfig
});

test('F-001: caller-controlled keys, ids and pages never reach serialized errors', async () => {
  const canary = 'ghp_' + 'a'.repeat(36);
  let providerCalls = 0;
  const env = aiEnv(async () => {
    providerCalls += 1;
    return { response: aiExample };
  });
  const brief = { name: 'Willow Studio', description: baseBrief.description };
  const options = { config: enabledConfig, useAi: true, env };
  const hero = { id: 'hero.editorial' };
  const leaks = [];
  for (const [label, input, opts, code, path] of [
    ['brief key', { ...brief, [canary]: 1 }, options, 'unknown_field', 'brief'],
    ['module key', { ...brief, modules: [{ ...hero, [canary]: 1 }] }, options, 'module_field_not_allowed', 'modules[0]'],
    ['option key', brief, { ...options, [canary]: 1 }, 'unknown_option', 'options'],
    ['config key', brief, { ...options, config: { ...enabledConfig, [canary]: 1 } }, 'unknown_adapter_config_field', 'config'],
    ['registry module key', brief, {
      ...options, registry: { ...DEFAULT_MODULE_REGISTRY, modules: [{ ...hero, [canary]: 1 }] }
    }, 'invalid_registry', 'registry'],
    ['module id', { ...brief, modules: [{ id: canary }] }, options, 'module_not_registered', 'modules[0].id'],
    ['module page', { ...brief, modules: [{ ...hero, page: canary }] }, options, 'unknown_module_page', 'modules[0].page'],
    ['shell page', { ...brief, modules: [{ id: 'header.centered', page: canary }] }, options, 'unknown_module_page', 'modules[0].page']
  ]) {
    await assert.rejects(() => ws25.adaptBriefToSiteSpec(input, opts), error => {
      const output = [
        JSON.stringify(error), String(error.stack), JSON.stringify(error.errors),
        JSON.stringify(error.formattedErrors), JSON.stringify(ws25.validateBusinessBrief(input))
      ].join('\n');
      if (output.includes('ghp_')) leaks.push(label);
      else {
        assert.equal(error.code, code, label);
        assert.equal(error.errors[0].path, path, label);
      }
      return true;
    }, label);
  }
  assert.deepEqual(leaks, []);
  assert.equal(providerCalls, 0);
});

test('F-002: manual, prompt and AI copy obey the WS24 content policy', async () => {
  const { specJson } = ws25.adaptManualBriefToSiteSpec(baseBrief, { config: enabledConfig });
  const brief = { name: 'Willow Studio', description: baseBrief.description };
  let providerCalls = 0;
  const aiOptions = answer => ({
    config: enabledConfig,
    useAi: true,
    env: aiEnv(async () => {
      providerCalls += 1;
      return { response: { ...aiExample, ...answer } };
    })
  });

  for (const [value, code] of [
    ['Ask about Bearer example', 'secret_detected'],
    ['ask about bearer example', 'secret_detected'],
    ['prefix ghp_short', 'secret_detected'],
    ['prefix github_pat_x', 'secret_detected'],
    ['prefix CFAT_x', 'secret_detected'],
    ['prefix sk-x', 'secret_detected'],
    ['prefix AKIA', 'secret_detected'],
    ['a PRIVATE KEY', 'secret_detected'],
    ['mytoken = x', 'secret_detected'],
    ['myfile: x', 'unsafe_content']
  ]) {
    // WS24 refuses this value, so WS25 must not return a spec carrying it.
    assert.throws(
      () => ws24.review(ws24Host, JSON.stringify({ ...JSON.parse(specJson), about: value })),
      /unsafe_content/, value
    );
    const refused = error => {
      assert.ok(error instanceof ws25.Ws25AdapterError, value);
      assert.equal(error.code, code, value);
      assert.equal(JSON.stringify(error).includes(value), false);
      return true;
    };
    providerCalls = 0;
    for (const change of [
      { name: value },
      { description: 'Family portraits and events. ' + value },
      { tagline: value },
      { about: value },
      { services: [value] }
    ]) {
      const input = { ...brief, ...change };
      assert.throws(() => ws25.adaptManualBriefToSiteSpec(input, { config: enabledConfig }), refused, value);
      await assert.rejects(() => ws25.adaptBriefToSiteSpec(input, aiOptions({})), refused, value);
    }
    assert.equal(providerCalls, 0, 'refused input must not reach the provider');
    for (const answer of [{ tagline: value }, { about: value }, { services: [value] }]) {
      await assert.rejects(() => ws25.adaptBriefToSiteSpec(brief, aiOptions(answer)), refused, value);
    }
    assert.equal(providerCalls, 3);
  }

  for (const result of [
    ws25.adaptManualBriefToSiteSpec({ name: 'Minimal Studio' }, { config: enabledConfig }),
    ...['ocean', 'forest', 'sunset', 'graphite'].map(theme =>
      ws25.adaptManualBriefToSiteSpec({ ...baseBrief, theme }, { config: enabledConfig })),
    await ws25.adaptBriefToSiteSpec(brief, aiOptions({}))
  ]) {
    assert.equal(ws24.review(ws24Host, result.specJson).files.length, 2);
  }

  // WS24 keeps its patterns private; fail here if either copy drifts.
  const ws24Source = readFileSync(resolve(ROOT, 'packages/site-spec/src/ws24-security/index.js'), 'utf8');
  assert.ok(ws24Source.includes('const unsafeText = ' + ws25.WS25_UNSAFE_TEXT + ';'));
  assert.ok(ws24Source.includes('const secretText = ' + ws25.WS25_SECRET_TEXT + ';'));
});

test('contract exposes wiring proposal, AI/mocked provider policy and no production side effects', () => {
  assert.equal(ws25.WS25_SCHEMA, 'launch-and-own/ws25-approved');
  assert.equal(ws25.WS25_VERSION, 1);
  assert.equal(ws25.WS25_SCOPE.productionSideEffects, false);
  assert.equal(ws25.WS25_DEPENDENCIES.secondPublishingStack, false);
  assert.equal(ws25.WS25_DEPENDENCIES.changesExistingOnePageOrZipPaths, false);
  assert.equal(ws25.WS25_AI_POLICY.optional, true);
  assert.equal(ws25.WS25_AI_POLICY.manualWorksWithoutAi, true);
  assert.equal(ws25.WS25_AI_POLICY.providerAbstraction, 'site/draft-site.mjs');
  assert.deepEqual([...ws25.WS25_AI_POLICY.providerExports], ['aiDraftConfigured', 'draftSiteFromBrief', 'SITE_DRAFT_SCHEMA']);
  assert.deepEqual([...ws25.WS25_REGISTRY_POLICY.excludedModules], ['contact.form']);
  assert.ok(ws25.WS25_WIRING_PATCH.some(entry =>
    entry.file === 'packages/site-spec/src/index.mjs' && entry.after.includes("export * from './ws25-approved/index.js'")));
  assert.ok(ws25.WS25_WIRING_PATCH.some(entry =>
    entry.file === 'packages/site-spec/package.json' && entry.after.includes('"./ws25": "./src/ws25-approved/index.js"')));
  assert.ok(ws25.WS25_WIRING_PATCH.some(entry =>
    entry.file === 'packages/site-spec/src/ws10-independent/review.mjs' && entry.after.includes('ws25-approved')));
  assert.equal(ws25.validateBusinessBrief(baseBrief).ok, true);
  assert.equal(ws25.validateBusinessBrief({ name: '' }).ok, false);
});
