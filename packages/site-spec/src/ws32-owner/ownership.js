// WS32 customer ownership confirmation (M6 hub #313, work thread #421).
//
// Pure ESM. Confirms from the exact WS31 artifact evidence that the generated
// source and static output belong to the customer, are self-contained,
// zero-dependency, rebuild without central services or provider credentials,
// and carry honest privacy/provenance limits. No Node built-ins, network,
// provider calls or file writes live here.

import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import {
  WS27_ENGINE_SOURCE_PATHS,
  WS27_REPRODUCIBLE_COMMANDS,
  WS27_SOURCE_FIXED_FILES,
  WS27_SOURCE_PATHS,
  WS27_SOURCE_ROLE_BY_FILE
} from '../ws27-standalone/contract.js';
import { canonicalJson, freezeDeep, isPlainObject } from '../ws23-verify/shared.js';
import {
  WS32_OWNERSHIP_CHECK_IDS,
  WS32_OWNERSHIP_SCHEMA,
  WS32_OWNERSHIP_VERSION
} from './contract.js';

const isHex64 = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isNonEmptyString = value => typeof value === 'string' && value.trim().length > 0;
const FORBIDDEN_STATIC_HTML = /<(?:script|iframe|form)\b|launch-and-own/iu;

function checkRow(id, ok, detail) {
  return { id, ok: ok === true, detail: detail ?? null };
}

function expectedSourceEntries() {
  return [...WS27_SOURCE_PATHS].sort();
}

function sourceEntriesValid(source) {
  const entries = source?.sourceArchive?.entries;
  if (!Array.isArray(entries) || entries.length !== WS27_SOURCE_PATHS.length) return false;
  const paths = entries.map(entry => entry?.path);
  if (canonicalJson(paths) !== canonicalJson(expectedSourceEntries())) return false;
  if (new Set(paths).size !== paths.length) return false;
  return entries.every(entry => {
    if (!isPlainObject(entry) || typeof entry.path !== 'string') return false;
    if (!isHex64(entry.sha256) || !Number.isInteger(entry.bytes) || entry.bytes <= 0) return false;
    if (entry.role !== (WS27_SOURCE_ROLE_BY_FILE[entry.path] ?? null)) return false;
    return true;
  });
}

function packageManifestValid(manifest) {
  if (!isPlainObject(manifest)) return false;
  const deps = manifest.dependencies;
  const devDeps = manifest.devDependencies;
  const noDeps = isPlainObject(deps) && Object.keys(deps).length === 0 &&
    isPlainObject(devDeps) && Object.keys(devDeps).length === 0;
  return manifest.private === true &&
    manifest.type === 'module' &&
    isNonEmptyString(manifest.name) &&
    isNonEmptyString(manifest.version) &&
    noDeps &&
    manifest.engines?.node === '>=22.5.0' &&
    isPlainObject(manifest.scripts) &&
    isNonEmptyString(manifest.scripts.build) &&
    isNonEmptyString(manifest.scripts.verify);
}

function reviewSourceArchive(handoff) {
  const source = handoff?.sourceExample;
  const sourceArchive = source?.sourceArchive;
  const staticArchive = source?.staticArchive;
  const entriesValid = sourceEntriesValid(source);
  const fixedPaths = WS27_SOURCE_FIXED_FILES.every(path =>
    Array.isArray(sourceArchive?.entries) && sourceArchive.entries.some(entry => entry.path === path));
  const buildScript = source?.buildScript;
  const buildConfig = source?.buildConfig;
  const buildEntry = Array.isArray(sourceArchive?.entries)
    ? sourceArchive.entries.find(entry => entry.path === 'build.mjs')
    : null;
  const configEntry = Array.isArray(sourceArchive?.entries)
    ? sourceArchive.entries.find(entry => entry.path === 'build-config.json')
    : null;
  const hashesMatchReferences =
    buildScript?.path === 'build.mjs' &&
    buildScript?.sha256 === buildEntry?.sha256 &&
    buildScript?.bytes === buildEntry?.bytes &&
    buildConfig?.path === 'build-config.json' &&
    buildConfig?.sha256 === configEntry?.sha256 &&
    buildConfig?.bytes === configEntry?.bytes;
  const packageValid = packageManifestValid(source?.packageManifest);
  const sourceArchiveValid = isPlainObject(sourceArchive) &&
    sourceArchive.file === 'site-source.zip' &&
    isHex64(sourceArchive.sha256) &&
    Number.isInteger(sourceArchive.bytes) && sourceArchive.bytes > 0 &&
    sourceArchive.entryCount === WS27_SOURCE_PATHS.length &&
    isHex64(sourceArchive.entriesDigest) &&
    entriesValid;
  const staticEntries = Array.isArray(staticArchive?.entries) ? staticArchive.entries : [];
  const staticArchiveValid = isPlainObject(staticArchive) &&
    staticArchive.file === 'site-static.zip' &&
    isHex64(staticArchive.sha256) &&
    Number.isInteger(staticArchive.bytes) && staticArchive.bytes > 0 &&
    staticArchive.entryCount === staticEntries.length &&
    staticEntries.length > 0 &&
    isHex64(staticArchive.entriesDigest) &&
    staticEntries.every(entry =>
      isPlainObject(entry) &&
      isNonEmptyString(entry.path) &&
      isHex64(entry.sha256) &&
      Number.isInteger(entry.bytes) && entry.bytes > 0);
  const clean = source?.cleanBuild;
  const cleanBuildValid = isPlainObject(clean) &&
    clean.ok === true &&
    clean.cleanEnvironment === true &&
    clean.networkUsed === false &&
    clean.centralServicesRequired === false &&
    clean.tempRemoved === true &&
    clean.matchesStaticArchive === true &&
    Array.isArray(clean.commandsRun);
  const zip = source?.zipContract;
  const zipContractValid = isPlainObject(zip) &&
    zip.ok === true &&
    zip.matchesExistingZipContract === true &&
    zip.publicationPathsValid === true &&
    zip.noNewPublicationCode === true;
  const flagsValid = source?.approvalRecorded === false &&
    source?.publication === false &&
    source?.published === false &&
    source?.ownerApprovalRequired === true &&
    source?.centralServicesRequired === false &&
    source?.independentBuild === true &&
    source?.offlineExport === true &&
    source?.importedZipSeparate === true &&
    source?.verified === true &&
    source?.cleanBuildOk === true &&
    source?.zipContractOk === true &&
    source?.cleanBuild?.ok === true &&
    source?.zipContract?.ok === true;
  const countsValid = source?.sourceFileCount === WS27_SOURCE_PATHS.length &&
    source?.engineFileCount === WS27_ENGINE_SOURCE_PATHS.length &&
    canonicalJson(source?.fixedFiles) === canonicalJson(WS27_SOURCE_FIXED_FILES) &&
    canonicalJson(source?.reproducibleCommands) === canonicalJson(WS27_REPRODUCIBLE_COMMANDS);
  const ok = entriesValid && fixedPaths && hashesMatchReferences && packageValid &&
    sourceArchiveValid && staticArchiveValid && cleanBuildValid && zipContractValid &&
    flagsValid && countsValid;
  return checkRow('source-archive-is-customer-owned', ok, {
    sourceFileCount: source?.sourceFileCount ?? null,
    engineFileCount: source?.engineFileCount ?? null,
    sourceArchiveEntryCount: sourceArchive?.entryCount ?? null,
    entriesValid,
    fixedFilesPresent: fixedPaths,
    buildHashesMatch: hashesMatchReferences,
    packageManifestZeroDependency: packageValid,
    cleanBuildOk: clean?.ok === true,
    zipContractOk: zip?.ok === true,
    flagsValid,
    countsValid
  });
}

function reviewStaticOutput(handoff) {
  const source = handoff?.sourceExample;
  const preview = handoff?.previewExample;
  const manifest = handoff?.evidence?.ws29?.manifest;
  const staticArchive = source?.staticArchive;
  const staticEntries = Array.isArray(staticArchive?.entries) ? staticArchive.entries : [];
  const previewFiles = Array.isArray(preview?.files) ? preview.files : [];
  const staticPaths = staticEntries.map(entry => entry.path).sort();
  const previewPaths = previewFiles.map(file => file.localPath).sort();
  const staticMatchesPreview = staticEntries.length === previewFiles.length &&
    canonicalJson(staticPaths) === canonicalJson(previewPaths) &&
    staticEntries.every(entry => {
      const file = previewFiles.find(candidate => candidate.localPath === entry.path);
      return file && file.sha256 === entry.sha256 && file.bytes === entry.bytes;
    });
  const manifestMatches = isPlainObject(manifest) &&
    manifest.allHashesMatch === true &&
    manifest.sourceArchiveSha256 === source?.sourceArchive?.sha256 &&
    manifest.staticArchiveSha256 === staticArchive?.sha256 &&
    manifest.sourceFileCount === WS27_SOURCE_PATHS.length &&
    manifest.staticFileCount === staticEntries.length &&
    Array.isArray(manifest.previewFiles) &&
    manifest.previewFiles.length === previewFiles.length &&
    Array.isArray(manifest.exportFiles) &&
    manifest.exportFiles.length === previewFiles.length;
  const forbidden = previewFiles.some(file =>
    typeof file?.content === 'string' && FORBIDDEN_STATIC_HTML.test(file.content));
  const hasContent = previewFiles.length > 0 &&
    previewFiles.some(file => typeof file?.content === 'string' && file.content.includes('<!doctype html>')) &&
    previewFiles.every(file => typeof file?.content === 'string' && file.content.length > 0);
  const ok = staticEntries.length > 0 &&
    staticMatchesPreview &&
    manifestMatches &&
    !forbidden &&
    hasContent &&
    preview?.verified === true &&
    preview?.previewOnly === true &&
    preview?.publication === false &&
    preview?.approvalRecorded === false;
  return checkRow('static-output-is-self-contained', ok, {
    previewFileCount: previewFiles.length,
    staticEntryCount: staticEntries.length,
    staticMatchesPreview,
    manifestMatches,
    forbiddenMarkup: forbidden,
    hasContent
  });
}

function reviewNoCentralDependency(handoff) {
  const source = handoff?.sourceExample;
  const manifest = handoff?.evidence?.ws29?.manifest;
  const ownership = handoff?.evidence?.ws30?.standaloneArtifacts;
  const ws29Summary = handoff?.evidence?.ws29?.summary;
  const checks = {
    sourceCentralServicesFalse: source?.centralServicesRequired === false,
    cleanBuildNoNetwork: source?.cleanBuild?.networkUsed === false,
    cleanBuildNoCentralServices: source?.cleanBuild?.centralServicesRequired === false,
    packageHasNoDependencies: isPlainObject(source?.packageManifest) &&
      isPlainObject(source.packageManifest.dependencies) &&
      Object.keys(source.packageManifest.dependencies).length === 0 &&
      isPlainObject(source.packageManifest.devDependencies) &&
      Object.keys(source.packageManifest.devDependencies).length === 0,
    ws30CentralServicesFalse: ownership?.centralServicesRequired === false,
    ws30CleanEnvironment: ownership?.cleanEnvironment === true,
    ws30CleanBuildOk: ownership?.cleanBuildOk === true,
    ws30MatchesStaticArchive: ownership?.matchesStaticArchive === true,
    ws29FetchCallsZero: ws29Summary?.fetchCalls === 0,
    ws29CentralServicesFalse: handoff?.evidence?.ws29?.environment?.centralServicesRequired === false,
    ws29CleanEnvironmentBuild: ws29Summary?.cleanEnvironmentBuild === true,
    noProviderOrPublicationEffects: handoff?.providerCalls === false &&
      handoff?.deployment === false &&
      handoff?.publication === false &&
      handoff?.productionWired === false,
    noContactSend: handoff?.evidence?.ws29?.contactClaims?.providerCalled === false &&
      handoff?.evidence?.ws29?.contactClaims?.externalSend === false &&
      handoff?.evidence?.ws29?.contactClaims?.mockVerified === false &&
      handoff?.evidence?.ws29?.contactClaims?.mockSimulated === true,
    staticArchiveHashBound: manifest?.staticArchiveSha256 === source?.staticArchive?.sha256 &&
      manifest?.sourceArchiveSha256 === source?.sourceArchive?.sha256,
    customerSourcePathPinned: source?.sourceFileCount === WS27_SOURCE_PATHS.length &&
      Array.isArray(source?.sourceArchive?.entries) &&
      source.sourceArchive.entries.some(entry => entry.path === 'site-spec.json' && entry.role === 'site-source') &&
      source.sourceArchive.entries.some(entry => entry.path === 'package-lock.json' && entry.role === 'lockfile')
  };
  const ok = Object.values(checks).every(Boolean);
  return checkRow('no-central-runtime-or-provider-dependency', ok, checks);
}

function reviewPrivacyAndProvenance(handoff) {
  const source = handoff?.sourceExample;
  const ws30 = handoff?.evidence?.ws30?.standaloneArtifacts;
  const check = source?.fixtureIdentityCheck;
  const markersOnlyExpected = check?.passed === true && check?.markerCount === 3;
  const archivePrivacy = ws30?.archivePrivacy === true && ws30?.previewProvenance === true;
  const noSecretsClaim = handoff?.productionReadiness?.productionReady === false &&
    handoff?.productionReadiness?.readyForOwnerReview === true;
  const blockersPresent = Array.isArray(handoff?.productionReadiness?.blockers) &&
    handoff.productionReadiness.blockers.some(blocker => blocker?.code === 'archive_provenance_unsigned');
  const ok = markersOnlyExpected && archivePrivacy && noSecretsClaim && blockersPresent &&
    source?.publication === false && source?.approvalRecorded === false &&
    handoff?.ownerAcceptanceRecorded === false && handoff?.selfApproved === false;
  return checkRow('fixture-privacy-and-provenance-limits-honest', ok, {
    fixtureIdentityCheckPassed: markersOnlyExpected,
    archivePrivacy,
    previewProvenance: ws30?.previewProvenance === true,
    productionReadinessBlockersRecorded: blockersPresent,
    provenanceLimitation:
      'Archive SHA-256 hashes prove byte consistency, not signed origin or single-use delivery.'
  });
}

export function buildCustomerOwnershipReview(handoff) {
  const source = handoff?.sourceExample;
  const checks = [
    reviewSourceArchive(handoff),
    reviewStaticOutput(handoff),
    reviewNoCentralDependency(handoff),
    reviewPrivacyAndProvenance(handoff)
  ];
  const ids = checks.map(entry => entry.id);
  const ok = checks.every(entry => entry.ok) &&
    ids.length === WS32_OWNERSHIP_CHECK_IDS.length &&
    WS32_OWNERSHIP_CHECK_IDS.every(id => ids.includes(id));
  const ownership = {
    customerOwnsSource: true,
    customerOwnsStaticOutput: true,
    customerControlsSiteSpec: true,
    customerControlsDomainsAndHosting: true,
    centralRuntimeDependency: false,
    providerCredentialsRequired: false,
    reproducibleCommands: [...WS27_REPRODUCIBLE_COMMANDS],
    sourceFileCount: WS27_SOURCE_PATHS.length,
    engineFileCount: WS27_ENGINE_SOURCE_PATHS.length,
    sourceArchiveSha256: source?.sourceArchive?.sha256 ?? null,
    staticArchiveSha256: source?.staticArchive?.sha256 ?? null,
    sourceArchiveBytes: source?.sourceArchive?.bytes ?? null,
    staticArchiveBytes: source?.staticArchive?.bytes ?? null,
    fixtureIdentityMarkerCount: source?.fixtureIdentityCheck?.markerCount ?? null,
    provenanceLimitations: [
      'Archive SHA-256 hashes prove byte consistency, not signed origin or single-use delivery.',
      'Customer ownership is confirmed from the offline generated source/static evidence; this gate writes no customer accounts, domains or provider resources.'
    ]
  };
  const ownershipDigest = sha256Hex(canonicalJson({
    ownership: {
      customerOwnsSource: ownership.customerOwnsSource,
      customerOwnsStaticOutput: ownership.customerOwnsStaticOutput,
      customerControlsSiteSpec: ownership.customerControlsSiteSpec,
      centralRuntimeDependency: ownership.centralRuntimeDependency,
      providerCredentialsRequired: ownership.providerCredentialsRequired,
      sourceFileCount: ownership.sourceFileCount,
      engineFileCount: ownership.engineFileCount,
      sourceArchiveSha256: ownership.sourceArchiveSha256,
      staticArchiveSha256: ownership.staticArchiveSha256,
      fixtureIdentityMarkerCount: ownership.fixtureIdentityMarkerCount
    },
    checks
  }));
  return freezeDeep({
    schema: WS32_OWNERSHIP_SCHEMA,
    version: WS32_OWNERSHIP_VERSION,
    ok,
    customerOwnershipConfirmed: ok,
    ownershipDigest,
    ownership,
    checks,
    summary: {
      checkCount: checks.length,
      passed: checks.filter(entry => entry.ok).length,
      failed: checks.filter(entry => !entry.ok).length,
      ok
    }
  });
}
