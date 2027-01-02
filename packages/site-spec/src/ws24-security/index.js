import { sha256Hex as sha } from '../../../../src/ws2-define/index.mjs';
import { canonicalJson, freezeDeep } from '../ws23-verify/shared.js';
import { resolveNativeSiteSpecAdapter } from '../ws23-verify/adapter.js';
import { validateWs23VerificationReport } from '../ws23-verify/verify.js';
import { validateSiteSpec, DEFAULT_MODULE_REGISTRY } from '../ws5-implement/index.mjs';
import { composeSite } from '../ws6-implement/index.mjs';
import { toLocalExportPath } from '../../../../src/ws3-define/index.mjs';

export const scope = 'ws24/v1:offline-ws6-static-only';
const digest = value => sha(canonicalJson(value));
const unsafeText = /[<>\u0000-\u001f\u007f\uD800-\uDFFF]|(?:javascript|data|vbscript|file|https?)\s*:|^\s*\/\//iu;
// Cloudflare: account/user API tokens, global keys, Origin CA keys, Turnstile secrets.
const secretText = /(?:gh[pousr]_|github_pat_|cf(?:at|ut|k)_|v1\.0-[0-9a-f]{24}-|0x4AAAAAAA|sk-|AKIA|Bearer\s+|PRIVATE KEY|(?:token|secret|password|api[_-]?key)\s*[:=])/i;
const unsafeKey = /^(?:__proto__|constructor|prototype)$|token|secret|password|credential|api[_-]?key|provider|callback|script|html|worker|asset|url|href|endpoint/i;

function requireSafe(condition, code) {
  if (!condition) throw new Error(code);
}

// Only inert JSON crosses the model boundary. Never echo model values in errors.
function parseSpec(json) {
  requireSafe(typeof json === 'string' && new TextEncoder().encode(json).length <= 65536, 'invalid_input');
  let spec;
  try {
    spec = JSON.parse(json);
  } catch {
    throw new Error('invalid_input');
  }
  function inspect(value, depth) {
    requireSafe(depth <= 16, 'invalid_input');
    if (typeof value === 'string') {
      requireSafe(!unsafeText.test(value) && !secretText.test(value), 'unsafe_content');
    }
    if (typeof value === 'number') requireSafe(Number.isFinite(value), 'invalid_input');
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        requireSafe(!unsafeKey.test(key), 'unsafe_field');
        inspect(child, depth + 1);
      }
    }
  }
  inspect(spec, 0);
  requireSafe(spec?.version === 2 && Array.isArray(spec.modules) &&
    spec.modules.every(module => DEFAULT_MODULE_REGISTRY.get(module?.id) &&
      module.id !== 'contact.form'), 'invalid_selection');
  return spec;
}

export function artifactManifest(files) {
  const paths = new Set();
  return files.map(({ path, localPath, content, sha256, bytes }) => {
    requireSafe(typeof path === 'string' && (path === 'public/site.css' || /^public\/[a-z0-9-]+\.html$/.test(path)) &&
      !paths.has(path) && toLocalExportPath(path) === localPath, 'unsafe_path');
    paths.add(path);
    requireSafe(typeof content === 'string' && sha(content) === sha256 &&
      new TextEncoder().encode(content).length === bytes, 'artifact_mismatch');
    return { path, localPath, sha256, bytes };
  });
}

// Host supplies fresh authenticated session, authoritative site and approval records.
export function review({ session, site, config }, json) {
  requireSafe(session?.authenticated === true && site &&
    [site.tenantId, site.ownerId, site.id, site.revision].every(s => typeof s === 'string' && s.trim()) &&
    session.tenantId === site.tenantId && session.userId === site.ownerId, 'forbidden');
  requireSafe(resolveNativeSiteSpecAdapter({ config }).active, 'disabled');
  const spec = parseSpec(json);
  const identity = { tenantId: site.tenantId, ownerId: site.ownerId, siteId: site.id, revision: site.revision };
  const options = { scopeKey: 'site:' + digest(identity), registry: DEFAULT_MODULE_REGISTRY };
  let files;
  try {
    if (validateSiteSpec(spec, options).ok) files = composeSite(spec, options).files;
  } catch {
    throw new Error('invalid_spec');
  }
  requireSafe(files?.length, 'invalid_spec');
  const plan = { scope, ...identity, specHash: digest(spec), manifest: artifactManifest(files) };
  return freezeDeep({ plan, digest: digest(plan), files });
}

export function exportApproved(host, json, preview, write) {
  const current = review(host, json);
  requireSafe(preview?.digest === current.digest && digest(preview.plan) === current.digest &&
    digest(artifactManifest(preview.files)) === digest(current.plan.manifest), 'stale_preview');
  const { approval, report, decision } = host;
  requireSafe(decision?.adr === 'ADR-WS24-001' && decision.scope === scope &&
    decision.status === 'owner-approved', 'scope_required');
  requireSafe(approval?.ownerId === host.site.ownerId && approval.action === 'export' &&
    approval.scope === scope && approval.digest === current.digest &&
    report?.ok === true && approval.reportHash === digest(report) &&
    report.prerequisitesAccepted === true && validateWs23VerificationReport(report).ok, 'approval_required');
  return write(current.files);
}
