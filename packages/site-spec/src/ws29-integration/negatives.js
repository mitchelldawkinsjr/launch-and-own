// WS29 pure negative probes (M6 hub #313).
//
// Exercises the real frozen entry points for malformed config, asset, URL, ZIP
// and stale-approval refusals. Pure ESM: no Node built-ins, filesystem writes,
// network calls or provider bindings. The runner passes trusted fixtures and
// the accepted verification report; every refusal asserts the export sink was
// not called. Node-only archive/clean-build tampering runs in ./runner.js.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import { validateContactFormAttachment } from '../../../../src/ws3-define/index.mjs';
import * as ws18 from '../ws18-industry/index.mjs';
import * as ws23 from '../ws23-verify/index.js';
import * as ws25 from '../ws25-approved/index.js';
import * as ws26 from '../ws26-deterministic/index.js';
import * as ws27 from '../ws27-standalone/index.js';
import * as ws28 from '../ws28-contact/index.js';
import { canonicalJson } from '../ws23-verify/shared.js';

export const WS29_CASE_SCHEMA = 'launch-and-own/ws29-integration-case';
export const WS29_CASE_VERSION = 1;

function observedError(error) {
  const code = typeof error?.code === 'string' && error.code.length > 0
    ? error.code
    : (typeof error?.message === 'string' ? error.message.slice(0, 80) : 'error');
  const errors = Array.isArray(error?.errors)
    ? error.errors.map(entry => ({
      code: typeof entry?.code === 'string' ? entry.code : '',
      message: typeof entry?.message === 'string' ? entry.message.slice(0, 160) : ''
    }))
    : [];
  return {
    code,
    message: typeof error?.message === 'string' ? error.message.slice(0, 200) : String(error),
    errors
  };
}

function matchesPattern(info, pattern) {
  return pattern.test(info.code) || pattern.test(info.message) ||
    info.errors.some(entry => pattern.test(entry.code) || pattern.test(entry.message));
}

function makeCase(group, id, expected, ok, observed, extras = {}) {
  return {
    schema: WS29_CASE_SCHEMA,
    version: WS29_CASE_VERSION,
    group,
    id,
    expected,
    ok: Boolean(ok),
    observed,
    ...extras
  };
}

function refusalCodes(result) {
  return (result?.errors ?? []).map(entry => entry.code);
}

function listHasCode(result, code) {
  return refusalCodes(result).includes(code);
}

export function runNegativeChecks(input) {
  const {
    host,
    config,
    brief,
    fields,
    approvedOutput,
    preview,
    standaloneBundle,
    engineSources,
    acceptedReport,
    malformedAssetSpec,
    industryValidationSpec
  } = input;
  const cases = [];
  const adapterConfig = {
    ...ws23.WS23_NATIVE_ADAPTER_DEFAULT_CONFIG,
    enabled: true
  };
  const check = (group, id, expected, fn) => {
    try {
      const result = fn();
      cases.push(makeCase(group, id, expected, result.ok === true, result.observed ?? null, result.extras ?? {}));
    } catch (error) {
      cases.push(makeCase(group, id, expected, false, observedError(error)));
    }
  };

  // ---- Malformed config -------------------------------------------------
  check('malformed-config', 'ws23-adapter-invalid-schema',
    'adapter config with wrong schema is refused (invalid_adapter_config_schema)', () => {
      const result = ws23.resolveNativeSiteSpecAdapter({
        config: { ...adapterConfig, schema: 'wrong-schema' }
      });
      return {
        ok: result.ok === false && result.active === false &&
          listHasCode(result, 'invalid_adapter_config_schema'),
        observed: { ok: result.ok, active: result.active, codes: refusalCodes(result) }
      };
    });

  check('malformed-config', 'ws23-adapter-imported-zip-conversion',
    'config trying to convert imported ZIP is refused (imported_zip_conversion_refused)', () => {
      const result = ws23.resolveNativeSiteSpecAdapter({
        config: { ...adapterConfig, allowImportedZipConversion: true }
      });
      return {
        ok: result.ok === false && result.active === false &&
          listHasCode(result, 'imported_zip_conversion_refused'),
        observed: { ok: result.ok, active: result.active, codes: refusalCodes(result) }
      };
    });

  check('malformed-config', 'ws23-adapter-imported-zip-source',
    'imported ZIP source stays separate with imported_zip_separate', () => {
      const result = ws23.resolveNativeSiteSpecAdapter({
        source: 'imported-zip',
        config: adapterConfig
      });
      return {
        ok: result.ok === false && result.active === false &&
          listHasCode(result, 'imported_zip_separate'),
        observed: { ok: result.ok, active: result.active, codes: refusalCodes(result) }
      };
    });

  check('malformed-config', 'ws25-invalid-theme',
    'manual brief with unknown theme is refused (unknown_theme)', () => {
      try {
        ws25.adaptManualBriefToSiteSpec({ ...brief, theme: 'neon' }, { config: adapterConfig });
        return { ok: false, observed: { code: 'no-error' } };
      } catch (error) {
        const info = observedError(error);
        return { ok: matchesPattern(info, /unknown_theme/), observed: info };
      }
    });

  check('malformed-config', 'ws25-callback-not-invoked',
    'brief callback-like value is refused without invoking it', () => {
      let callbacks = 0;
      let info = null;
      try {
        ws25.adaptManualBriefToSiteSpec({
          ...brief,
          name: () => {
            callbacks += 1;
            return 'called';
          }
        }, { config: adapterConfig });
        info = { code: 'no-error' };
      } catch (error) {
        info = observedError(error);
      }
      return {
        ok: callbacks === 0 && matchesPattern(info, /callback_not_accepted/),
        observed: { ...info, callbacks },
        extras: { callbacks }
      };
    });

  check('malformed-config', 'ws28-config-malformed-type',
    'non-object contact config is refused (invalid_config)', () => {
      const result = ws28.resolveContactIntegration({ config: 'not-an-object' });
      return {
        ok: result.ok === false && result.state === 'refused' &&
          listHasCode(result, 'invalid_config'),
        observed: { state: result.state, codes: refusalCodes(result) }
      };
    });

  check('malformed-config', 'ws28-unsupported-provider',
    'unsupported contact provider is refused (unsupported_provider)', () => {
      const result = ws28.resolveContactIntegration({
        config: { ...config, provider: 'formspree' }
      });
      return {
        ok: result.ok === false && result.state === 'refused' &&
          listHasCode(result, 'unsupported_provider'),
        observed: { state: result.state, codes: refusalCodes(result) }
      };
    });

  check('malformed-config', 'ws28-invalid-limits',
    'out-of-range contact limits are refused (invalid_limits)', () => {
      const result = ws28.resolveContactIntegration({
        config: { ...config, limits: { ...config.limits, retentionDays: 0 } }
      });
      return {
        ok: result.ok === false && listHasCode(result, 'invalid_limits'),
        observed: { state: result.state, codes: refusalCodes(result) }
      };
    });

  check('malformed-config', 'ws28-callback-not-invoked',
    'contact config callback is refused without invocation (callback_not_accepted)', () => {
      let callbacks = 0;
      const result = ws28.resolveContactIntegration({
        config: {
          ...config,
          onSubmitted: () => {
            callbacks += 1;
            return true;
          }
        }
      });
      return {
        ok: callbacks === 0 && result.ok === false &&
          listHasCode(result, 'callback_not_accepted'),
        observed: { state: result.state, codes: refusalCodes(result), callbacks },
        extras: { callbacks }
      };
    });

  check('malformed-config', 'ws28-consent-required',
    'contact config without both cost and privacy consent is refused (consent_required)', () => {
      const result = ws28.resolveContactIntegration({
        config: { ...config, consent: { costApproved: true, privacyApproved: false } }
      });
      return {
        ok: result.ok === false && listHasCode(result, 'consent_required'),
        observed: { state: result.state, codes: refusalCodes(result) }
      };
    });

  check('malformed-config', 'ws26-disabled-host',
    'disabled native adapter config refuses preview generation (disabled)', () => {
      try {
        ws26.generateExactPreview({
          host: { ...host, config: { ...host.config, enabled: false } },
          approvedOutput
        });
        return { ok: false, observed: { code: 'no-error' } };
      } catch (error) {
        const info = observedError(error);
        return { ok: matchesPattern(info, /disabled/), observed: info };
      }
    });

  // ---- Malformed asset --------------------------------------------------
  const cleanOutput = [{
    path: 'index.html',
    content: '<!doctype html><html><head><meta charset="utf-8"></head><body><main><h1>OK</h1></main></body></html>'
  }];
  const outputRefusal = (group, id, expected, files, code, options) => {
    check(group, id, expected, () => {
      const result = ws27.validateStandaloneOutputFiles(files, options);
      return {
        ok: result.ok === false && listHasCode(result, code),
        observed: { ok: result.ok, codes: refusalCodes(result) }
      };
    });
  };

  outputRefusal('malformed-asset', 'ws27-unauthorized-extension',
    'binary/unlisted output asset is refused (unauthorized_asset)',
    [...cleanOutput, { path: 'logo.png', content: 'PNG' }], 'unauthorized_asset');
  outputRefusal('malformed-asset', 'ws27-duplicate-output-path',
    'duplicate output path is refused (duplicate_path)',
    [cleanOutput[0], { ...cleanOutput[0], content: '<p>duplicate</p>' }], 'duplicate_path');
  outputRefusal('malformed-asset', 'ws27-path-traversal-asset',
    'path traversal output path is refused (path_traversal)',
    [cleanOutput[0], { path: '../secret.png', content: 'x' }], 'path_traversal');
  outputRefusal('malformed-asset', 'ws27-forbidden-markup-asset',
    'remote media/script markup is refused (forbidden_markup)',
    [{ path: 'index.html', content: '<!doctype html><html><body><img src="https://evil.example/x.png" onerror="alert(1)"></body></html>' }],
    'forbidden_markup');
  outputRefusal('malformed-asset', 'ws27-secret-asset-content',
    'secret-like asset content is refused (secret_detected)',
    [{ path: 'index.html', content: '<!doctype html><html><body><p>' + 'cfat_' + 'a'.repeat(40) + '</p></body></html>' }],
    'secret_detected');
  outputRefusal('malformed-asset', 'ws27-customer-data-content',
    'customer/submission data content is refused (customer_data_detected)',
    [{ path: 'index.html', content: '<!doctype html><html><body><p>INSERT INTO submissions VALUES (1)</p></body></html>' }],
    'customer_data_detected');

  check('malformed-asset', 'ws27-engine-extra-source',
    'extra engine source path is refused (path_traversal/unauthorized_source_path)', () => {
      try {
        ws27.createStandaloneExport({
          host,
          approvedOutput,
          engineSources: [...engineSources, { path: '../evil.mjs', content: 'export const evil = true;' }]
        });
        return { ok: false, observed: { code: 'no-error' } };
      } catch (error) {
        const info = observedError(error);
        return {
          ok: matchesPattern(info, /^(?:path_traversal|unauthorized_source_path)$/),
          observed: info
        };
      }
    });

  check('malformed-asset', 'ws27-engine-missing-source',
    'missing reviewed engine source is refused (engine_source_mismatch)', () => {
      try {
        ws27.createStandaloneExport({
          host,
          approvedOutput,
          engineSources: engineSources.slice(1)
        });
        return { ok: false, observed: { code: 'no-error' } };
      } catch (error) {
        const info = observedError(error);
        return { ok: matchesPattern(info, /engine_source_mismatch/), observed: info };
      }
    });

  check('malformed-asset', 'ws27-engine-tampered-source',
    'tampered reviewed engine content is refused (engine_source_mismatch)', () => {
      const tampered = engineSources.map((file, index) => index === 0
        ? { path: file.path, content: file.content + '\n// tampered by ws29 probe\n' }
        : file);
      try {
        ws27.createStandaloneExport({
          host,
          approvedOutput,
          engineSources: tampered
        });
        return { ok: false, observed: { code: 'no-error' } };
      } catch (error) {
        const info = observedError(error);
        return { ok: matchesPattern(info, /engine_source_mismatch/), observed: info };
      }
    });

  if (malformedAssetSpec) {
    check('malformed-asset', 'ws18-branding-contrast',
      'invalid branding contrast is refused (branding_contrast_failed)', () => {
        const mutated = JSON.parse(JSON.stringify(malformedAssetSpec));
        mutated.branding = {
          name: 'WS29 contrast probe',
          accent: '#f0f0f0',
          accentForeground: '#ffffff',
          focusRing: '#ffffff'
        };
        const result = ws18.validateWs18Spec(mutated, { scopeKey: 'site:ws29-bad-branding' });
        return {
          ok: result.ok === false &&
            result.errors.some(entry => entry.code === 'branding_contrast_failed'),
          observed: { ok: result.ok, codes: result.errors.map(entry => entry.code) }
        };
      });
    check('malformed-asset', 'ws18-media-rights',
      'invalid media rights claim is refused by WS18 validation', () => {
        const mutated = JSON.parse(JSON.stringify(malformedAssetSpec));
        const mediaModule = mutated.modules.find(entry =>
          Array.isArray(entry.props?.items) &&
          entry.props.items.some(item => item && Object.hasOwn(item, 'rights')));
        if (!mediaModule) {
          return { ok: false, observed: { code: 'no-media-module-fixture' } };
        }
        mediaModule.props.items.find(item => Object.hasOwn(item, 'rights')).rights = 'third-party';
        const result = ws18.validateWs18Spec(mutated, { scopeKey: 'site:ws29-bad-rights' });
        return {
          ok: result.ok === false &&
            result.errors.some(entry => entry.code === 'rights_invalid_value' ||
              entry.code === 'media_rights_alt_mismatch'),
          observed: { ok: result.ok, codes: result.errors.map(entry => entry.code) }
        };
      });
  }

  // ---- Malformed URL ----------------------------------------------------
  check('malformed-url', 'ws28-worker-http',
    'non-HTTPS contact worker URL is refused (invalid_worker_url)', () => {
      const result = ws28.resolveContactIntegration({
        config: {
          ...config,
          contactForm: { ...config.contactForm, workerUrl: 'http://demo-form.acct.workers.dev' }
        }
      });
      return {
        ok: result.ok === false && listHasCode(result, 'invalid_worker_url'),
        observed: { state: result.state, codes: refusalCodes(result) }
      };
    });

  check('malformed-url', 'ws28-worker-not-worker-host',
    'non Cloudflare workers.dev contact URL is refused (invalid_worker_url)', () => {
      const result = ws28.resolveContactIntegration({
        config: {
          ...config,
          contactForm: { ...config.contactForm, workerUrl: 'https://evil.example/submit' }
        }
      });
      return {
        ok: result.ok === false && listHasCode(result, 'invalid_worker_url'),
        observed: { state: result.state, codes: refusalCodes(result) }
      };
    });

  check('malformed-url', 'ws28-sitekey-short',
    'short contact sitekey is refused (invalid_sitekey)', () => {
      const result = ws28.resolveContactIntegration({
        config: {
          ...config,
          contactForm: { ...config.contactForm, sitekey: 'short' }
        }
      });
      return {
        ok: result.ok === false && listHasCode(result, 'invalid_sitekey'),
        observed: { state: result.state, codes: refusalCodes(result) }
      };
    });

  check('malformed-url', 'ws3-contact-attachment-http',
    'WS3 contact form attachment refuses non-HTTPS URL (invalid_worker_url)', () => {
      const result = validateContactFormAttachment({
        workerUrl: 'http://demo-form.acct.workers.dev',
        sitekey: 'sitekey-12345678'
      });
      return {
        ok: result.ok === false && listHasCode(result, 'invalid_worker_url'),
        observed: { ok: result.ok, codes: refusalCodes(result) }
      };
    });

  outputRefusal('malformed-url', 'ws27-javascript-link',
    'javascript: link in static output is refused (malicious_link)',
    [{ path: 'index.html', content: '<!doctype html><html><body><a href="javascript:alert(1)">x</a></body></html>' }],
    'malicious_link');
  outputRefusal('malformed-url', 'ws27-entity-obfuscated-link',
    'entity-obfuscated javascript: link is refused (malicious_link)',
    [{ path: 'index.html', content: '<!doctype html><html><body><a href="java&#115;cript:alert(1)">x</a></body></html>' }],
    'malicious_link');
  outputRefusal('malformed-url', 'ws27-protocol-relative-link',
    'protocol-relative link is refused (malicious_link)',
    [{ path: 'index.html', content: '<!doctype html><html><body><a href="//evil.example">x</a></body></html>' }],
    'malicious_link');
  outputRefusal('malformed-url', 'ws27-external-https-link',
    'external https link is refused in static output (malicious_link)',
    [{ path: 'index.html', content: '<!doctype html><html><body><a href="https://evil.example">x</a></body></html>' }],
    'malicious_link');
  outputRefusal('malformed-url', 'ws27-css-url-reference',
    'CSS url() reference is refused in static output (malicious_link)',
    [{ path: 'index.html', content: '<!doctype html><html><head><style>.x{background:url(https://evil.example/x.png)}</style></head><body><div class="x">x</div></body></html>' }],
    'malicious_link');
  outputRefusal('malformed-url', 'ws27-css-import',
    'CSS @import is refused in static output (malicious_link)',
    [{ path: 'index.html', content: '<!doctype html><html><head><style>@import url(https://evil.example/x.css);</style></head><body><p>x</p></body></html>' }],
    'malicious_link');

  check('malformed-url', 'ws26-forged-spec-javascript-url',
    'forged spec URL/scheme content is refused (unsafe_content)', () => {
      const forgedSpec = { ...approvedOutput.spec, tagline: 'javascript:alert(1)' };
      const forgedJson = canonicalJson(forgedSpec);
      const forged = {
        ...approvedOutput,
        spec: forgedSpec,
        specJson: forgedJson,
        specDigest: sha256Hex(forgedJson)
      };
      try {
        ws26.generateExactPreview({ host, approvedOutput: forged });
        return { ok: false, observed: { code: 'no-error' } };
      } catch (error) {
        const info = observedError(error);
        return { ok: matchesPattern(info, /unsafe_content/), observed: info };
      }
    });

  check('malformed-url', 'ws28-field-url-unsafe',
    'contact field message with URL/markup is refused (unsafe_content)', () => {
      const result = ws28.validateContactFields({
        ...fields,
        message: 'Visit https://evil.example now'
      });
      return {
        ok: result.ok === false &&
          result.errors.some(entry => entry.code === 'unsafe_content'),
        observed: { ok: result.ok, codes: result.errors.map(entry => entry.code) }
      };
    });

  if (industryValidationSpec) {
    check('malformed-url', 'ws18-contact-email-url',
      'non-email contact URL is refused by WS18 validation (contact_email_invalid)', () => {
        const mutated = JSON.parse(JSON.stringify(industryValidationSpec));
        mutated.contactEmail = 'https://evil.example/contact';
        const result = ws18.validateWs18Spec(mutated, { scopeKey: 'site:ws29-bad-email' });
        return {
          ok: result.ok === false &&
            result.errors.some(entry => entry.code === 'contact_email_invalid'),
          observed: { ok: result.ok, codes: result.errors.map(entry => entry.code) }
        };
      });
  }

  // ---- Malformed ZIP ----------------------------------------------------
  const zipCase = (id, expected, pattern, fn) => {
    check('malformed-zip', id, expected, () => {
      try {
        fn();
        return { ok: false, observed: { code: 'no-error' } };
      } catch (error) {
        const info = observedError(error);
        return { ok: matchesPattern(info, pattern), observed: info };
      }
    });
  };
  zipCase('zip-corrupt-bytes',
    'arbitrary corrupt ZIP bytes are refused (invalid_archive)',
    /invalid_archive/,
    () => ws27.readStoreZip(new Uint8Array([1, 2, 3, 4])));
  zipCase('zip-truncated-archive',
    'truncated static archive is refused (invalid_archive)',
    /invalid_archive/,
    () => ws27.readStoreZip(standaloneBundle.staticBuild.archive.bytes.slice(0, -5)));
  zipCase('zip-crc-tampered',
    'tampered payload byte fails CRC check (invalid_archive)',
    /invalid_archive/,
    () => {
      const tampered = new Uint8Array(standaloneBundle.staticBuild.archive.bytes);
      const index = Math.min(tampered.length - 1, 64);
      tampered[index] = tampered[index] ^ 0xff;
      return ws27.readStoreZip(tampered);
    });
  zipCase('zip-write-path-traversal',
    'ZIP writer refuses traversal path (invalid_zip_path)',
    /invalid_zip_path/,
    () => ws27.writeStoreZip([{ path: '../evil.txt', content: 'x' }]));
  zipCase('zip-write-duplicate-path',
    'ZIP writer refuses duplicate path (duplicate_zip_path)',
    /duplicate_zip_path/,
    () => ws27.writeStoreZip([
      { path: 'a.txt', content: 'one' },
      { path: 'a.txt', content: 'two' }
    ]));
  zipCase('zip-write-hidden-path',
    'ZIP writer refuses hidden/dotfile path (invalid_zip_path)',
    /invalid_zip_path/,
    () => ws27.writeStoreZip([{ path: '.env', content: 'x' }]));

  // ---- Stale approval ---------------------------------------------------
  const report = acceptedReport;
  const reportHash = sha256Hex(canonicalJson(report));
  const approval = {
    ownerId: host.site.ownerId,
    action: 'export',
    scope: ws26.WS26_APPROVED_SCOPE,
    digest: preview.digest,
    reportHash
  };
  const trusted = {
    ...host,
    approval,
    report,
    decision: {
      adr: 'ADR-WS24-001',
      scope: ws26.WS26_APPROVED_SCOPE,
      status: 'owner-approved'
    }
  };

  const exportCase = (id, expected, hostOverride, options = {}) => {
    let sinkCalls = 0;
    const trustedHost = hostOverride ?? trusted;
    try {
      const returned = ws26.exportApprovedModular({
        host: trustedHost,
        approvedOutput,
        preview: options.preview ?? preview,
        sink: () => {
          sinkCalls += 1;
          return 'written';
        }
      });
      if (options.expectSuccess) {
        cases.push(makeCase('stale-approval', id, expected,
          returned === 'written' && sinkCalls === 1,
          { returned, sinkCalls }, { sinkCalls }));
        return;
      }
      cases.push(makeCase('stale-approval', id, expected, false,
        { code: 'no-error', message: 'Refusal unexpectedly succeeded', sinkCalls }, { sinkCalls }));
    } catch (error) {
      const info = observedError(error);
      if (options.expectSuccess) {
        cases.push(makeCase('stale-approval', id, expected, false, info, { sinkCalls }));
        return;
      }
      cases.push(makeCase('stale-approval', id, expected,
        matchesPattern(info, options.pattern) && sinkCalls === 0,
        { ...info, sinkCalls }, { sinkCalls }));
    }
  };

  exportCase('ws26-approved-export-valid',
    'exact owner approval + report hash reaches the export sink once', trusted, {
      expectSuccess: true
    });
  exportCase('ws26-stale-approval-digest',
    'approval for an old preview digest is refused (approval_required) with no sink call',
    { ...trusted, approval: { ...approval, digest: 'old-digest' } }, { pattern: /approval_required/ });
  exportCase('ws26-stale-report-hash',
    'approval with a stale report hash is refused (approval_required) with no sink call',
    { ...trusted, approval: { ...approval, reportHash: '0'.repeat(64) } }, { pattern: /approval_required/ });
  exportCase('ws26-missing-decision',
    'missing owner decision is refused (scope_required) with no sink call',
    { ...trusted, decision: null }, { pattern: /scope_required/ });
  exportCase('ws26-wrong-owner-approval',
    'approval for another owner is refused (approval_required) with no sink call',
    { ...trusted, approval: { ...approval, ownerId: 'other-owner' } }, { pattern: /approval_required/ });
  exportCase('ws26-substituted-report',
    'substituted report is refused (approval_required) with no sink call',
    { ...trusted, report: { ...report, status: 'substituted' } }, { pattern: /approval_required/ });
  exportCase('ws26-stale-revision-preview',
    'stale site revision preview is refused with no sink call',
    { ...trusted, site: { ...trusted.site, revision: '2' } },
    { pattern: /stale_preview|preview_content_mismatch/ });
  exportCase('ws26-unauthenticated-export',
    'unauthenticated export is refused (forbidden) with no sink call',
    { ...trusted, session: { ...trusted.session, authenticated: false } }, { pattern: /forbidden/ });
  exportCase('ws26-wrong-tenant-export',
    'wrong-tenant export is refused (forbidden) with no sink call',
    { ...trusted, session: { ...trusted.session, tenantId: 'other-tenant' } }, { pattern: /forbidden/ });
  exportCase('ws26-tampered-preview-manifest',
    'tampered preview manifest is refused with no sink call',
    trusted,
    {
      preview: { ...preview, manifest: { ...preview.manifest, buildHash: 'b'.repeat(64) } },
      pattern: /manifest_mismatch|preview_content_mismatch|stale_preview/
    });

  check('stale-approval', 'ws26-callback-not-invoked',
    'callback-like export host value is refused without invoking callback or sink', () => {
      let callbackCalls = 0;
      let sinkCalls = 0;
      let info = null;
      try {
        ws26.exportApprovedModular({
          host: {
            ...trusted,
            hook: () => {
              callbackCalls += 1;
              return true;
            }
          },
          approvedOutput,
          preview,
          sink: () => {
            sinkCalls += 1;
          }
        });
        info = { code: 'no-error' };
      } catch (error) {
        info = observedError(error);
      }
      return {
        ok: callbackCalls === 0 && sinkCalls === 0 &&
          matchesPattern(info, /callback_not_accepted/),
        observed: { ...info, callbackCalls, sinkCalls },
        extras: { callbackCalls, sinkCalls }
      };
    });

  const standaloneExportCase = (id, expected, hostOverride, options = {}) => {
    let sinkCalls = 0;
    const trustedHost = hostOverride ?? trusted;
    try {
      const returned = ws27.exportApprovedStandalone({
        host: trustedHost,
        approvedOutput,
        preview: options.preview ?? preview,
        engineSources,
        sink: () => {
          sinkCalls += 1;
          return 'exported';
        }
      });
      if (options.expectSuccess) {
        cases.push(makeCase('stale-approval', id, expected,
          returned === 'exported' && sinkCalls === 1,
          { returned, sinkCalls }, { sinkCalls }));
        return;
      }
      cases.push(makeCase('stale-approval', id, expected, false,
        { code: 'no-error', message: 'Refusal unexpectedly succeeded', sinkCalls }, { sinkCalls }));
    } catch (error) {
      const info = observedError(error);
      if (options.expectSuccess) {
        cases.push(makeCase('stale-approval', id, expected, false, info, { sinkCalls }));
        return;
      }
      cases.push(makeCase('stale-approval', id, expected,
        matchesPattern(info, options.pattern) && sinkCalls === 0,
        { ...info, sinkCalls }, { sinkCalls }));
    }
  };

  standaloneExportCase('ws27-approved-export-valid',
    'exact owner approval reaches the standalone export sink once', trusted, {
      expectSuccess: true
    });
  standaloneExportCase('ws27-stale-approval-digest',
    'stale standalone approval digest is refused with no sink call',
    { ...trusted, approval: { ...approval, digest: 'old-digest' } }, { pattern: /approval_required/ });
  standaloneExportCase('ws27-stale-preview-revision',
    'stale standalone preview revision is refused with no sink call',
    { ...trusted, site: { ...trusted.site, revision: '2' } },
    { pattern: /stale_preview|preview_content_mismatch|preview_mismatch/ });
  standaloneExportCase('ws27-unauthenticated-export',
    'unauthenticated standalone export is refused (forbidden) with no sink call',
    { ...trusted, session: { ...trusted.session, authenticated: false } }, { pattern: /forbidden/ });
  standaloneExportCase('ws27-disabled-export',
    'disabled adapter config refuses standalone export with no sink call',
    { ...trusted, config: { ...trusted.config, enabled: false } }, { pattern: /disabled/ });
  standaloneExportCase('ws27-tampered-preview-files',
    'tampered standalone preview files are refused with no sink call',
    trusted,
    {
      preview: {
        ...preview,
        files: [{
          ...preview.files[0],
          content: preview.files[0].content + '<!-- substituted -->'
        }, ...preview.files.slice(1)]
      },
      pattern: /preview_content_mismatch|preview_mismatch|artifact_mismatch|stale_preview/
    });

  return {
    cases,
    summary: {
      total: cases.length,
      passed: cases.filter(entry => entry.ok).length,
      failed: cases.filter(entry => !entry.ok).length,
      refusalSinkCalls: cases
        .filter(entry => entry.id !== 'ws26-approved-export-valid' && entry.id !== 'ws27-approved-export-valid')
        .reduce((total, entry) => total + (entry.sinkCalls ?? 0), 0)
    }
  };
}
