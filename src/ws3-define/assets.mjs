// WS3-DEFINE asset rights/status contract (hub #313, work thread #318).
//
// M0/M1 generated designs are text + inline scoped CSS only. The asset
// pipeline stays disabled; this module defines the future record shape, rights
// bases/licenses, status vocabulary and admission refusal. Admission never
// writes, uploads, calls a provider or invokes a callback.

import { ASSET_RULES, canonicalJson, sha256Hex } from '../ws2-define/index.mjs';
import { validateSafeText, validateNoSecrets } from './safety.mjs';

const error = (code, path, message) => Object.freeze({ code, path: path ?? '', message });

export const ASSET_CONTRACT_SCHEMA = 'launch-and-own/asset-rights';
export const ASSET_CONTRACT_VERSION = 1;

export const ASSET_RIGHTS_CONTRACT = Object.freeze({
  schema: ASSET_CONTRACT_SCHEMA,
  version: ASSET_CONTRACT_VERSION,
  pipeline: Object.freeze({
    enabled: false,
    status: ASSET_RULES.status,
    reason: ASSET_RULES.reason,
    owner: ASSET_RULES.rightsStatusOwner,
    admissionRule:
      'admitAssets always refuses with assets_disabled until an owner-approved asset contract and wiring change enable ' +
      'content-addressed upload/preview/provision/verify.'
  }),
  pathPattern: ASSET_RULES.futurePathPattern,
  extensionAllowlist: ASSET_RULES.extensionAllowlist,
  extensionMediaTypes: Object.freeze({
    png: 'image/png',
    jpg: 'image/jpeg',
    webp: 'image/webp',
    avif: 'image/avif',
    woff2: 'font/woff2'
  }),
  excludedExtensions: ASSET_RULES.excludedExtensions,
  maxAssetBytes: ASSET_RULES.maxAssetBytes,
  maxAssetsPerSite: ASSET_RULES.maxAssetsPerSite,
  statuses: Object.freeze(['pending', 'approved', 'rejected', 'revoked']),
  admissibleStatus: 'approved',
  requiredRecordFields: Object.freeze([
    'path', 'sha256', 'bytes', 'mediaType', 'extension', 'altText', 'rights', 'status', 'provenance'
  ]),
  rightsFields: Object.freeze(['basis', 'holder', 'license', 'evidence']),
  provenanceFields: Object.freeze(['source', 'recordedAt', 'note']),
  rightsBases: Object.freeze({
    original: Object.freeze({
      allowedLicenses: Object.freeze(['own-work']),
      evidenceRequired: false
    }),
    licensed: Object.freeze({
      allowedLicenses: Object.freeze(['commercial-license', 'cc-by-4.0']),
      evidenceRequired: true
    }),
    'public-domain': Object.freeze({
      allowedLicenses: Object.freeze(['cc0-1.0', 'public-domain']),
      evidenceRequired: true
    })
  }),
  forbiddenSchemes: ASSET_RULES.forbiddenSchemes,
  forbiddenPatterns: ASSET_RULES.forbiddenPatterns,
  rules: Object.freeze([
    'Assets stay disabled in M0/M1: any asset admission returns assets_disabled and admitted [].',
    'Future paths are content-addressed /assets/<64 hex>.<ext> with extension allowlist png/jpg/webp/avif/woff2; svg/html/js/css are excluded.',
    'sha256 must be 64 lowercase hex, match the path digest and the authoritative bytes; bytes must be 1..524288.',
    'mediaType must match the extension map; altText is required plain text (1-240 chars, no HTML/JS/URLs/secrets).',
    'Rights require basis original|licensed|public-domain, holder, an allowed license and evidence when licensed/public-domain.',
    'Status is one of pending|approved|rejected|revoked; only approved would be admissible in a future enabled contract.',
    'Provenance records source, ISO date and optional note without secrets/PII; unknown fields, remote URLs and raw HTML/JS are rejected.',
    'Maximum 12 assets per site and no duplicate paths; no provider call or file write occurs in validation.'
  ])
});

const EXTENSION_MEDIA = ASSET_RIGHTS_CONTRACT.extensionMediaTypes;
const ASSET_PATH_PATTERN = new RegExp(ASSET_RULES.futurePathPattern);
const REQUIRED_FIELDS = ASSET_RIGHTS_CONTRACT.requiredRecordFields;
const RIGHTS_FIELDS = ASSET_RIGHTS_CONTRACT.rightsFields;
const PROVENANCE_FIELDS = ASSET_RIGHTS_CONTRACT.provenanceFields;

export function validateAssetRecord(record, { path = 'asset', requireApproved = false } = {}) {
  const errors = [];
  const push = (code, fieldPath, message) => errors.push(error(code, path + (fieldPath ? '.' + fieldPath : ''), message));
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_asset_record', path, 'Asset record must be an object')]) });
  }
  for (const key of Object.keys(record)) {
    if (!REQUIRED_FIELDS.includes(key)) push('unknown_asset_field', key, 'Unknown asset field: ' + key);
  }
  for (const field of REQUIRED_FIELDS) {
    if (!Object.hasOwn(record, field)) push('missing_asset_field', field, 'Missing asset field: ' + field);
  }

  const digestMatch = typeof record.path === 'string' ? /^\/assets\/([a-f0-9]{64})\.([a-z0-9]+)$/.exec(record.path) : null;
  if (typeof record.path !== 'string' || !ASSET_PATH_PATTERN.test(record.path) || !digestMatch) {
    push('invalid_asset_path', 'path', 'Asset path must be content-addressed /assets/<64 hex>.<allowed ext>');
  } else {
    const pathDigest = digestMatch[1];
    const pathExtension = digestMatch[2];
    if (!ASSET_RULES.extensionAllowlist.includes(pathExtension)) {
      push('asset_extension_forbidden', 'extension', 'Asset extension is not allowlisted: ' + pathExtension);
    }
    if (record.extension !== pathExtension) push('asset_extension_mismatch', 'extension', 'Extension must match asset path suffix');
    if (record.sha256 !== pathDigest) push('asset_digest_mismatch', 'sha256', 'sha256 must equal the digest in the asset path');
  }
  if (typeof record.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(record.sha256)) {
    push('invalid_asset_digest', 'sha256', 'sha256 must be 64 lowercase hex characters');
  }
  if (typeof record.extension !== 'string' || !ASSET_RULES.extensionAllowlist.includes(record.extension)) {
    if (!errors.some(entry => entry.code === 'asset_extension_forbidden')) {
      push('asset_extension_forbidden', 'extension', 'Asset extension is not allowlisted');
    }
  } else if (record.mediaType !== EXTENSION_MEDIA[record.extension]) {
    push('asset_media_type_mismatch', 'mediaType', 'Media type must match the extension allowlist');
  }
  if (!Number.isInteger(record.bytes) || record.bytes < 1) {
    push('invalid_asset_bytes', 'bytes', 'Asset bytes must be a positive integer');
  } else if (record.bytes > ASSET_RULES.maxAssetBytes) {
    push('asset_too_large', 'bytes', 'Asset exceeds ' + ASSET_RULES.maxAssetBytes + ' bytes');
  }
  if (typeof record.altText !== 'string') {
    push('invalid_asset_alt_text', 'altText', 'Asset altText must be plain text');
  } else {
    const checked = validateSafeText(record.altText, {
      path: path + '.altText',
      allowEmpty: false,
      minChars: 1,
      maxChars: 240
    });
    for (const entry of checked.errors) {
      errors.push(error(entry.code === 'text_required' ? 'asset_alt_text_required' : entry.code, entry.path, entry.message));
    }
  }

  const rights = record.rights;
  if (!rights || typeof rights !== 'object' || Array.isArray(rights)) {
    push('invalid_asset_rights', 'rights', 'Asset rights must be an object');
  } else {
    for (const key of Object.keys(rights)) {
      if (!RIGHTS_FIELDS.includes(key)) push('unknown_asset_rights_field', 'rights.' + key, 'Unknown rights field: ' + key);
    }
    for (const field of RIGHTS_FIELDS) {
      if (!Object.hasOwn(rights, field)) push('missing_asset_rights_field', 'rights.' + field, 'Missing rights field: ' + field);
    }
    const basis = rights.basis;
    if (typeof basis !== 'string' || !Object.hasOwn(ASSET_RIGHTS_CONTRACT.rightsBases, basis)) {
      push('invalid_rights_basis', 'rights.basis', 'Rights basis must be original, licensed or public-domain');
    } else {
      const policy = ASSET_RIGHTS_CONTRACT.rightsBases[basis];
      if (!policy.allowedLicenses.includes(rights.license)) {
        push('invalid_asset_license', 'rights.license', 'License is not allowed for rights basis ' + basis);
      }
      if (policy.evidenceRequired && (typeof rights.evidence !== 'string' || rights.evidence.trim() === '')) {
        push('rights_evidence_required', 'rights.evidence', 'Rights evidence is required for basis ' + basis);
      }
    }
    if (typeof rights.holder !== 'string') {
      push('invalid_rights_holder', 'rights.holder', 'Rights holder must be plain text');
    } else {
      const checked = validateSafeText(rights.holder, {
        path: path + '.rights.holder',
        allowEmpty: false,
        minChars: 1,
        maxChars: 120
      });
      for (const entry of checked.errors) errors.push(entry);
    }
    if (rights.evidence !== null && rights.evidence !== undefined) {
      if (typeof rights.evidence !== 'string') {
        push('invalid_rights_evidence', 'rights.evidence', 'Rights evidence must be text or null');
      } else if (rights.evidence.trim() !== '') {
        const checked = validateSafeText(rights.evidence, {
          path: path + '.rights.evidence',
          allowEmpty: true,
          maxChars: 500
        });
        for (const entry of checked.errors) errors.push(entry);
      }
    }
  }

  if (!ASSET_RIGHTS_CONTRACT.statuses.includes(record.status)) {
    push('invalid_asset_status', 'status', 'Asset status must be pending, approved, rejected or revoked');
  } else if (requireApproved && record.status !== ASSET_RIGHTS_CONTRACT.admissibleStatus) {
    push('asset_not_approved', 'status', 'Asset status must be approved for admission');
  }

  const provenance = record.provenance;
  if (!provenance || typeof provenance !== 'object' || Array.isArray(provenance)) {
    push('invalid_asset_provenance', 'provenance', 'Asset provenance must be an object');
  } else {
    for (const key of Object.keys(provenance)) {
      if (!PROVENANCE_FIELDS.includes(key)) push('unknown_asset_provenance_field', 'provenance.' + key, 'Unknown provenance field: ' + key);
    }
    for (const required of ['source', 'recordedAt']) {
      if (!Object.hasOwn(provenance, required)) push('missing_asset_provenance_field', 'provenance.' + required, 'Missing provenance field: ' + required);
    }
    if (typeof provenance.source !== 'string') {
      push('invalid_asset_provenance', 'provenance.source', 'Provenance source must be plain text');
    } else {
      for (const entry of validateSafeText(provenance.source, {
        path: path + '.provenance.source',
        allowEmpty: false,
        minChars: 1,
        maxChars: 80
      }).errors) errors.push(entry);
    }
    if (typeof provenance.recordedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(provenance.recordedAt)) {
      push('invalid_asset_provenance_date', 'provenance.recordedAt', 'Provenance date must be YYYY-MM-DD');
    }
    if (provenance.note !== undefined) {
      if (typeof provenance.note !== 'string') {
        push('invalid_asset_provenance', 'provenance.note', 'Provenance note must be plain text');
      } else {
        for (const entry of validateSafeText(provenance.note, {
          path: path + '.provenance.note',
          allowEmpty: true,
          maxChars: 200
        }).errors) errors.push(entry);
      }
    }
  }
  for (const finding of validateNoSecrets(record, { path }).errors) errors.push(finding);
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

export function validateAssetSet(records, { path = 'assets', requireApproved = false } = {}) {
  const errors = [];
  if (!Array.isArray(records)) {
    return Object.freeze({ ok: false, errors: Object.freeze([error('invalid_asset_set', path, 'Asset set must be an array')]) });
  }
  if (records.length > ASSET_RIGHTS_CONTRACT.maxAssetsPerSite) {
    errors.push(error('too_many_assets', path, 'At most ' + ASSET_RIGHTS_CONTRACT.maxAssetsPerSite + ' assets are allowed per site'));
  }
  const seen = new Set();
  records.forEach((record, index) => {
    const result = validateAssetRecord(record, { path: path + '[' + index + ']', requireApproved });
    for (const entry of result.errors) errors.push(entry);
    if (record && typeof record.path === 'string') {
      if (seen.has(record.path)) errors.push(error('duplicate_asset_path', path + '[' + index + '].path', 'Duplicate asset path: ' + record.path));
      seen.add(record.path);
    }
  });
  return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
}

// M0/M1 admission gate: the pipeline is disabled by contract, so this always
// refuses and never returns admitted records, uploads or calls a provider.
export function admitAssets(records) {
  const errors = [error('assets_disabled', 'assets', 'Asset pipeline is disabled pending an owner-approved asset contract')];
  const validation = validateAssetSet(records, { path: 'assets', requireApproved: true });
  for (const entry of validation.errors) errors.push(entry);
  return Object.freeze({
    ok: false,
    admitted: Object.freeze([]),
    errors: Object.freeze(errors)
  });
}

export function assetRecordDigest(record) {
  return sha256Hex(canonicalJson(record));
}

export function assetSetDigest(records) {
  return sha256Hex(canonicalJson(records));
}
