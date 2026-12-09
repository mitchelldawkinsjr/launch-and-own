// WS5 — explicit data export for uninstall.
//
// WS2 already forces an explicit acknowledgement (`facts.deleteData`) before
// any uninstall deletes a resource the catalogue marks as holding customer
// data. What the owner still needs — and this epic promises — is the other
// half: an actual export they can run before the uninstall, with a durable,
// verifiable record that it happened.
//
//   obligation  Derived from the uninstall manifest and the catalogue: which
//               dispositions destroy data-holding resources, what the
//               service declares about that data, and the two honest ways
//               forward (export first, or acknowledge destruction).
//   run         Executes the export through an injected server function
//               (`exportData`) — this layer never reads a credential, calls
//               a provider or touches customer content — and records a
//               redacted export record: digests, counts and delivery notes
//               only, never content.
//   gate        Before any destructive dispatch that disposes of data, the
//               disposal must be satisfied by a fresh export record covering
//               exactly those resources, or by the manifest's explicit
//               `deleteData` acknowledgement. Belt and braces on top of
//               WS2: if a future loosening or a wiring bug ever produces a
//               data-deleting manifest without the acknowledgement, this
//               gate still blocks the dispatch.

import {
  deepFreeze,
  digestOf,
  fenceDigest,
  getService,
  isDigest,
  validateManifest
} from '../../src/ws2-provisioning/index.mjs';
import { assertNoCredentialMaterial } from '../../src/ws2-provisioning/manifest.mjs';
import { fail } from '../ws4-orchestration/errors.mjs';

export const EXPORT_VERSION = 1;
export const EXPORT_RECORD_KIND = 'launch-and-own-data-export-record';
export const EXPORT_OBLIGATION_KIND = 'launch-and-own-data-export-obligation';
export const DEFAULT_EXPORT_TTL_SECONDS = 24 * 60 * 60;

const RECORD_KEYS = Object.freeze([
  'v', 'kind', 'service', 'siteId', 'fenceDigest', 'resourceKeys',
  'digest', 'bytes', 'fileCount', 'delivery', 'exportedAt', 'expiresAt'
]);
const DELIVERY_NOTE = /^[A-Za-z0-9 .,_:-]{0,128}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function exactKeys(value, expected) {
  return isPlainObject(value) &&
    Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function descriptorFor(service, key) {
  const descriptor = service.resources.find(resource => resource.key === key);
  if (!descriptor) fail('unknown_resource', 'Unknown resource ' + String(key));
  return descriptor;
}

// The resources an uninstall will destroy that the catalogue marks as
// holding customer data.
export function dataDisposalResources({ manifest } = {}) {
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'uninstall') {
    fail('invalid_export_manifest', 'A disposal obligation is derived from an uninstall manifest');
  }
  const service = getService(normalized.service);
  const keys = [];
  for (const entry of normalized.resources) {
    const descriptor = descriptorFor(service, entry.key);
    if (descriptor.uninstall.requiresDataDeletionAcknowledgement !== true) continue;
    if (entry.disposition === 'delete' || entry.disposition === 'cascade') keys.push(entry.key);
  }
  return Object.freeze(keys.sort());
}

// What the uninstall review must tell the owner before they decide.
export function buildExportObligation({ manifest, baseManifest } = {}) {
  const normalized = validateManifest(manifest);
  const resourceKeys = dataDisposalResources({ manifest: normalized });
  if (baseManifest) {
    const base = validateManifest(baseManifest);
    if (base.service !== normalized.service) {
      fail('invalid_export_manifest', 'The obligation belongs to another service');
    }
  }
  return deepFreeze({
    v: EXPORT_VERSION,
    kind: EXPORT_OBLIGATION_KIND,
    service: normalized.service,
    siteId: normalized.fence.site.id,
    fenceDigest: fenceDigest(normalized.fence),
    resourceKeys: Object.freeze([...resourceKeys]),
    dataClassification: normalized.facts.dataClassification,
    retentionDays: normalized.facts.retentionDays,
    destructive: resourceKeys.length > 0,
    acknowledgementRequired: resourceKeys.length > 0,
    exportAvailable: resourceKeys.length > 0
  });
}

export function validateExportRecord(record) {
  if (!exactKeys(record, RECORD_KEYS)) {
    fail('invalid_export_record', 'An export record has unexpected or missing fields');
  }
  if (record.v !== EXPORT_VERSION || record.kind !== EXPORT_RECORD_KIND) {
    fail('invalid_export_record', 'Unsupported export record version or kind');
  }
  if (typeof record.service !== 'string' || !record.service) {
    fail('invalid_export_record', 'An export record names its service');
  }
  if (typeof record.siteId !== 'string' || !record.siteId) {
    fail('invalid_export_record', 'An export record names its site');
  }
  if (!isDigest(record.fenceDigest)) {
    fail('invalid_export_record', 'An export record is bound to a tenant fence');
  }
  if (!Array.isArray(record.resourceKeys) || !record.resourceKeys.length ||
      record.resourceKeys.some(key => typeof key !== 'string') ||
      new Set(record.resourceKeys).size !== record.resourceKeys.length) {
    fail('invalid_export_record', 'An export record covers a non-empty set of resources');
  }
  if (!isDigest(record.digest)) {
    fail('invalid_export_record', 'An export record proves its content with a digest');
  }
  if (!Number.isSafeInteger(record.bytes) || record.bytes < 0 ||
      !Number.isSafeInteger(record.fileCount) || record.fileCount < 0) {
    fail('invalid_export_record', 'An export record counts bytes and files');
  }
  if (typeof record.delivery !== 'string' || !DELIVERY_NOTE.test(record.delivery)) {
    fail('invalid_export_record', 'An export record names its delivery in owner language');
  }
  if (!Number.isSafeInteger(record.exportedAt) || record.exportedAt < 1 ||
      !Number.isSafeInteger(record.expiresAt) || record.expiresAt <= record.exportedAt) {
    fail('invalid_export_record', 'An export record is timestamped with an expiry');
  }
  assertNoCredentialMaterial(record, '$exportRecord');
  return deepFreeze(record);
}

// Execute the owner's export. `exportData({ manifest, baseManifest,
// resourceKeys })` is the trusted server function that reads the customer's
// data from their own provider account and hands it to the owner; what it
// returns about that operation is digests and counts, never content.
export async function runDataExport({
  manifest, baseManifest = null, resourceKeys, exportData,
  now, ttlSeconds = DEFAULT_EXPORT_TTL_SECONDS
} = {}) {
  const normalized = validateManifest(manifest);
  if (typeof exportData !== 'function') {
    fail('invalid_export_binding', 'A server export function is required');
  }
  if (!Number.isSafeInteger(now) || now < 1) {
    fail('invalid_export_time', 'now must be an epoch second');
  }
  if (!Array.isArray(resourceKeys) || !resourceKeys.length ||
      resourceKeys.some(key => typeof key !== 'string')) {
    fail('invalid_export_scope', 'An export names the resources it covers');
  }
  const service = getService(normalized.service);
  for (const key of resourceKeys) {
    const descriptor = descriptorFor(service, key);
    if (descriptor.uninstall.requiresDataDeletionAcknowledgement !== true) {
      fail('invalid_export_scope',
        'Resource ' + key + ' holds no data the catalogue marks for export');
    }
  }
  const result = await exportData({ manifest: normalized, baseManifest, resourceKeys });
  if (!isPlainObject(result) || !isDigest(result.digest) ||
      !Number.isSafeInteger(result.bytes) || result.bytes < 0 ||
      !Number.isSafeInteger(result.fileCount) || result.fileCount < 0 ||
      typeof result.delivery !== 'string' || !DELIVERY_NOTE.test(result.delivery)) {
    fail('invalid_export_result',
      'The export function reports a digest, byte and file counts and owner-language delivery');
  }
  return validateExportRecord({
    v: EXPORT_VERSION,
    kind: EXPORT_RECORD_KIND,
    service: normalized.service,
    siteId: normalized.fence.site.id,
    fenceDigest: fenceDigest(normalized.fence),
    resourceKeys: Object.freeze([...resourceKeys].sort()),
    digest: result.digest,
    bytes: result.bytes,
    fileCount: result.fileCount,
    delivery: result.delivery,
    exportedAt: now,
    expiresAt: now + ttlSeconds
  });
}

// The export ledger: redacted records, validated on save, looked up by
// fence + service + exact resource coverage. A durable binding replaces the
// memory map with the same validation in front.
export function createExportLedger() {
  const records = new Map(); // record digest -> record

  function save(record) {
    const normalized = validateExportRecord(record);
    if (records.has(normalized.digest)) {
      fail('export_record_duplicate', 'This export record already exists');
    }
    records.set(normalized.digest, normalized);
    return normalized;
  }

  function recordFor({ manifest, resourceKeys, at }) {
    const normalized = validateManifest(manifest);
    const wanted = [...resourceKeys].sort();
    let best = null;
    for (const record of records.values()) {
      if (record.service !== normalized.service ||
          record.siteId !== normalized.fence.site.id ||
          record.fenceDigest !== fenceDigest(normalized.fence)) continue;
      if (wanted.some(key => !record.resourceKeys.includes(key))) continue;
      if (at >= record.expiresAt) continue;
      if (!best || record.exportedAt > best.exportedAt) best = record;
    }
    return best;
  }

  return deepFreeze({
    v: EXPORT_VERSION,
    save,
    recordFor,
    list: () => Object.freeze([...records.values()])
  });
}

// The disposal gate. `via` tells the owner screen and the audit log which
// honest path satisfied it: a fresh export record, or the manifest's
// explicit data-deletion acknowledgement.
export function assertDataDisposalSafe({ manifest, baseManifest = null, ledger, now } = {}) {
  if (!ledger || typeof ledger.recordFor !== 'function') {
    fail('invalid_export_ledger', 'A data disposal gate needs the export ledger');
  }
  if (!Number.isSafeInteger(now) || now < 1) {
    fail('invalid_export_time', 'now must be an epoch second');
  }
  const normalized = validateManifest(manifest);
  if (normalized.kind !== 'uninstall') {
    fail('invalid_export_manifest', 'A disposal gate guards an uninstall manifest');
  }
  const keys = dataDisposalResources({ manifest: normalized });
  if (!keys.length) {
    return deepFreeze({ safe: true, via: 'none', resourceKeys: [] });
  }
  const record = ledger.recordFor({ manifest: normalized, resourceKeys: keys, at: now });
  if (record) {
    return deepFreeze({
      safe: true, via: 'export', resourceKeys: Object.freeze([...keys]),
      recordDigest: record.digest, exportedAt: record.exportedAt
    });
  }
  if (normalized.facts.deleteData === true) {
    return deepFreeze({
      safe: true, via: 'acknowledgement', resourceKeys: Object.freeze([...keys])
    });
  }
  fail('export_or_acknowledgement_required',
    'Deleting ' + keys.join(', ') + ' needs a fresh data export or the explicit ' +
      'data-deletion acknowledgement',
    { resourceKeys: keys });
}
