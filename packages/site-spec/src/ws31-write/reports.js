// WS31 compatibility and performance report builders (M6 hub #313, #420).
//
// Pure deterministic builders over live evidence already gathered by the
// offline WS29/WS30 modules and local measurements. No Node built-ins, network
// calls, provider bindings or production performance claims live here.

import { freezeDeep } from '../ws23-verify/shared.js';
import {
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_SOURCE_PATHS
} from '../ws27-standalone/contract.js';
import {
  WS31_COMPATIBILITY_SCHEMA,
  WS31_COMPATIBILITY_VERSION,
  WS31_LIMITS,
  WS31_PERFORMANCE_SCHEMA,
  WS31_PERFORMANCE_VERSION,
  WS31_RECORDED_M4_PERFORMANCE,
  WS31_REQUIRED_COMPATIBILITY_CHECKS,
  WS31_REQUIRED_PERFORMANCE_MEASUREMENTS
} from './contract.js';

function findCheck(report, id) {
  for (const group of report?.groups ?? []) {
    for (const check of group.checks ?? []) {
      if (check.id === id) return check;
    }
  }
  return null;
}

function checkRow(id, ok, source, details = null) {
  const row = {
    id,
    ok: ok === true,
    source
  };
  if (details !== null) row.details = details;
  return row;
}

export function buildWs31CompatibilityReport({
  ws29Report,
  ws23ContractVersions,
  ws23AdapterPosture,
  ws23Rollback
}) {
  const compatibility = ws29Report?.compatibility ?? {};
  const group = (ws29Report?.groups ?? []).find(entry => entry.id === 'backwards-compatibility');
  const checks = [
    checkRow('ws29-backwards-compatibility',
      ws29Report?.ok === true && group?.ok === true &&
      compatibility.recomposedDeterministically === true &&
      compatibility.legacySiteRenderer === true &&
      compatibility.registriesUnchanged === true,
      'WS29 groups.backwards-compatibility',
      {
        recomposedDeterministically: compatibility.recomposedDeterministically === true,
        legacySiteRenderer: compatibility.legacySiteRenderer === true,
        registriesUnchanged: compatibility.registriesUnchanged === true,
        groupOk: group?.ok === true
      }),
    checkRow('legacy-site-renderer',
      findCheck(ws29Report, 'legacy-site-renderer')?.ok === true,
      'WS29 checks.legacy-site-renderer'),
    checkRow('manual-brief-without-ai',
      findCheck(ws29Report, 'manual-brief-without-ai')?.ok === true,
      'WS29 checks.manual-brief-without-ai'),
    checkRow('m5-pipeline-deterministic',
      findCheck(ws29Report, 'm5-pipeline-deterministic')?.ok === true,
      'WS29 checks.m5-pipeline-deterministic'),
    checkRow('registries-unchanged-no-checkout',
      findCheck(ws29Report, 'registries-unchanged-no-checkout')?.ok === true,
      'WS29 checks.registries-unchanged-no-checkout'),
    checkRow('native-adapter-default-disabled',
      findCheck(ws29Report, 'native-adapter-default-disabled')?.ok === true &&
      ws23AdapterPosture?.defaultStatus === 'disabled',
      'WS29 + WS23 evaluateNativeAdapterPosture',
      {
        defaultStatus: ws23AdapterPosture?.defaultStatus ?? null,
        productionWired: ws23AdapterPosture?.productionWired === true,
        importedZipSeparate: ws23AdapterPosture?.importedZipSeparate === true
      }),
    checkRow('unconfigured-contact-default',
      findCheck(ws29Report, 'unconfigured-contact-default')?.ok === true,
      'WS29 checks.unconfigured-contact-default'),
    checkRow('zip-staging-publication-shape',
      findCheck(ws29Report, 'zip-staging-publication-shape')?.ok === true,
      'WS29 checks.zip-staging-publication-shape'),
    checkRow('ws23-live-contract-versions',
      ws23ContractVersions?.ok === true,
      'WS23 evaluateContractVersions',
      {
        checkedStreams: ws23ContractVersions?.checkedStreams ?? null,
        checkedConstants: ws23ContractVersions?.checkedConstants ?? null
      }),
    checkRow('ws23-native-adapter-posture',
      ws23AdapterPosture?.ok === true &&
      ws23AdapterPosture?.defaultStatus === 'disabled' &&
      ws23AdapterPosture?.importedZipStatus === 'refused' &&
      ws23AdapterPosture?.productionWired === false,
      'WS23 evaluateNativeAdapterPosture',
      {
        defaultStatus: ws23AdapterPosture?.defaultStatus ?? null,
        optInStatus: ws23AdapterPosture?.optInStatus ?? null,
        importedZipStatus: ws23AdapterPosture?.importedZipStatus ?? null,
        productionWired: ws23AdapterPosture?.productionWired === true
      }),
    checkRow('ws23-rollback-plan',
      ws23Rollback?.ok === true,
      'WS23 evaluateRollbackPlan')
  ];
  const expectedIds = [...WS31_REQUIRED_COMPATIBILITY_CHECKS];
  const ids = checks.map(entry => entry.id);
  const ok = checks.every(entry => entry.ok) &&
    ids.length === expectedIds.length &&
    expectedIds.every(id => ids.includes(id));
  return freezeDeep({
    schema: WS31_COMPATIBILITY_SCHEMA,
    version: WS31_COMPATIBILITY_VERSION,
    ok,
    checks,
    summary: {
      checkCount: checks.length,
      passed: checks.filter(entry => entry.ok).length,
      failed: checks.filter(entry => !entry.ok).length,
      ok
    },
    ws29Compatibility: {
      recomposedDeterministically: compatibility.recomposedDeterministically === true,
      legacySiteRenderer: compatibility.legacySiteRenderer === true,
      registriesUnchanged: compatibility.registriesUnchanged === true
    }
  });
}

export function buildWs31PerformanceReport({
  measurements,
  sizes,
  recordedM4Report,
  recordedM4Validation
}) {
  const list = Array.isArray(measurements) ? measurements.map(entry => ({
    id: entry.id,
    ms: entry.ms,
    kind: 'local-node-runtime-observation',
    scope: 'offline library call on bundled fixtures; not production hosting'
  })) : [];
  const measurementMap = new Map(list.map(entry => [entry.id, entry]));
  const measurementOk = WS31_REQUIRED_PERFORMANCE_MEASUREMENTS.every(id => {
    const entry = measurementMap.get(id);
    return entry && typeof entry.ms === 'number' && Number.isFinite(entry.ms) &&
      entry.ms >= 0 && entry.ms <= WS31_LIMITS.maxMeasurementMs;
  });
  const assertions = [
    {
      id: 'preview-file-count-within-limit',
      ok: Number.isInteger(sizes?.previewFileCount) &&
        sizes.previewFileCount > 0 &&
        sizes.previewFileCount <= WS31_LIMITS.maxPreviewFiles,
      observed: sizes?.previewFileCount ?? null,
      limit: WS31_LIMITS.maxPreviewFiles
    },
    {
      id: 'preview-bytes-positive',
      ok: Number.isInteger(sizes?.previewBytes) && sizes.previewBytes > 0,
      observed: sizes?.previewBytes ?? null
    },
    {
      id: 'source-archive-within-limit',
      ok: Number.isInteger(sizes?.sourceArchiveBytes) &&
        sizes.sourceArchiveBytes > 0 &&
        sizes.sourceArchiveBytes <= WS31_LIMITS.maxSourceArchiveBytes,
      observed: sizes?.sourceArchiveBytes ?? null,
      limit: WS31_LIMITS.maxSourceArchiveBytes
    },
    {
      id: 'static-archive-within-limit',
      ok: Number.isInteger(sizes?.staticArchiveBytes) &&
        sizes.staticArchiveBytes > 0 &&
        sizes.staticArchiveBytes <= WS31_LIMITS.maxStaticArchiveBytes,
      observed: sizes?.staticArchiveBytes ?? null,
      limit: WS31_LIMITS.maxStaticArchiveBytes
    },
    {
      id: 'source-entry-count-matches-ws27-allowlist',
      ok: sizes?.sourceEntryCount === WS27_SOURCE_PATHS.length,
      observed: sizes?.sourceEntryCount ?? null,
      expected: WS27_SOURCE_PATHS.length
    },
    {
      id: 'preview-and-static-file-counts-match',
      ok: Number.isInteger(sizes?.previewFileCount) &&
        sizes.previewFileCount === sizes?.staticEntryCount,
      observed: {
        previewFileCount: sizes?.previewFileCount ?? null,
        staticEntryCount: sizes?.staticEntryCount ?? null
      }
    },
    {
      id: 'reproducible-commands-present',
      ok: Array.isArray(sizes?.reproducibleCommands) &&
        WS27_REPRODUCIBLE_COMMANDS.every(command => sizes.reproducibleCommands.includes(command)),
      observed: Array.isArray(sizes?.reproducibleCommands) ? sizes.reproducibleCommands : []
    },
    {
      id: 'recorded-m4-performance-valid',
      ok: recordedM4Validation?.ok === true &&
        recordedM4Validation?.targetMet === true &&
        recordedM4Report?.ok === true &&
        recordedM4Report?.summary?.targetMet === true &&
        recordedM4Report?.performanceDigest === WS31_RECORDED_M4_PERFORMANCE.performanceDigest &&
        recordedM4Report?.matrixDigest === WS31_RECORDED_M4_PERFORMANCE.matrixDigest,
      observed: {
        validated: recordedM4Validation?.ok === true,
        performanceDigest: recordedM4Report?.performanceDigest ?? null,
        status: recordedM4Report?.summary?.status ?? null,
        targetMet: recordedM4Report?.summary?.targetMet === true
      }
    }
  ];
  const recorded = recordedM4Report
    ? {
      sourcePath: WS31_RECORDED_M4_PERFORMANCE.sourcePath,
      performanceDigest: recordedM4Report.performanceDigest,
      matrixDigest: recordedM4Report.matrixDigest,
      status: recordedM4Report.summary?.status ?? null,
      targetMet: recordedM4Report.summary?.targetMet === true,
      summary: {
        pageCount: recordedM4Report.summary?.pageCount ?? null,
        passCount: recordedM4Report.summary?.passCount ?? null,
        exceptionCount: recordedM4Report.summary?.exceptionCount ?? null,
        unmeasuredCount: recordedM4Report.summary?.unmeasuredCount ?? null,
        targetMet: recordedM4Report.summary?.targetMet === true,
        status: recordedM4Report.summary?.status ?? null
      },
      targets: {
        tool: recordedM4Report.targets?.tool ?? null,
        lighthousePerformanceMin: recordedM4Report.targets?.lighthousePerformanceMin ?? null,
        lcpMsMax: recordedM4Report.targets?.lcpMsMax ?? null,
        clsMax: recordedM4Report.targets?.clsMax ?? null,
        formFactor: recordedM4Report.targets?.formFactor ?? null,
        representativePageIds: [...(recordedM4Report.targets?.representativePageIds ?? [])]
      },
      conditions: {
        tool: recordedM4Report.conditions?.tool ?? null,
        lighthouseVersion: recordedM4Report.conditions?.lighthouseVersion ?? null,
        formFactor: recordedM4Report.conditions?.formFactor ?? null,
        throttlingMethod: recordedM4Report.conditions?.throttlingMethod ?? null,
        runsPerPage: recordedM4Report.conditions?.runsPerPage ?? null,
        server: {
          host: recordedM4Report.conditions?.server?.host ?? null,
          protocol: recordedM4Report.conditions?.server?.protocol ?? null,
          loopbackOnly: recordedM4Report.conditions?.server?.loopbackOnly === true,
          staticPreview: recordedM4Report.conditions?.server?.staticPreview === true
        }
      },
      validated: recordedM4Validation?.ok === true,
      scope: WS31_RECORDED_M4_PERFORMANCE.scope
    }
    : null;
  const ok = measurementOk &&
    list.length === WS31_REQUIRED_PERFORMANCE_MEASUREMENTS.length &&
    assertions.every(entry => entry.ok);
  return freezeDeep({
    schema: WS31_PERFORMANCE_SCHEMA,
    version: WS31_PERFORMANCE_VERSION,
    ok,
    notice:
      'WS31 performance measurements are local offline Node in-process observations plus validated recorded M4 loopback Lighthouse evidence. They are not production-hosted, CDN, physical-device or independent-customer performance acceptance.',
    measurements: list,
    sizes: {
      previewFileCount: sizes?.previewFileCount ?? null,
      previewBytes: sizes?.previewBytes ?? null,
      sourceArchiveBytes: sizes?.sourceArchiveBytes ?? null,
      staticArchiveBytes: sizes?.staticArchiveBytes ?? null,
      sourceEntryCount: sizes?.sourceEntryCount ?? null,
      staticEntryCount: sizes?.staticEntryCount ?? null,
      reproducibleCommands: Array.isArray(sizes?.reproducibleCommands)
        ? [...sizes.reproducibleCommands]
        : []
    },
    assertions,
    recordedM4Lighthouse: recorded,
    summary: {
      ok,
      measurementCount: list.length,
      measurementOk,
      assertionCount: assertions.length,
      assertionsPassed: assertions.filter(entry => entry.ok).length,
      assertionsFailed: assertions.filter(entry => !entry.ok).length,
      scope: 'local-offline-observation-only'
    }
  });
}
