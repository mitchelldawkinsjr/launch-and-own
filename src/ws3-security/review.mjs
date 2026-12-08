// Machine-readable record of the Domain/OAuth security and cost review.
//
// This is a review, not an approval. Every finding names evidence and an owner.
// A finding marked "open" is a known gap that must be closed by the named owner
// before the affected capability is enabled. The contract is ready for Domain
// review when every area has a finding and every open item has a remediation;
// it is not approved until the named Domain/OAuth reviewer signs the exact
// artifact on a specific review or comment. An in-branch record cannot approve
// itself, so CONTRACT_APPROVAL stays pending until
// recordDomainOauthSignoff installs the owner's attributable signoff.

import { deepFreeze, digestOf, isDigest } from '../ws2-provisioning/canonical.mjs';
import { fail } from './errors.mjs';

export const REVIEW_VERSION = 1;
export const REVIEW_KIND = 'launch-and-own-domain-oauth-review';
export const REVIEWED_AT = '2026-12-08';

export const REVIEW_AREAS = Object.freeze([
  'least-privilege-grants',
  'tenant-fencing',
  'credential-lifetime',
  'explicit-consent',
  'provider-plan-limits',
  'privacy-retention',
  'replay',
  'revocation',
  'no-durable-central-credentials'
]);

export const REVIEW_STATUSES = Object.freeze(['open', 'accepted', 'mitigated', 'verified']);
export const REVIEW_SEVERITIES = Object.freeze(['critical', 'high', 'medium', 'low']);
export const REVIEW_OWNERS = Object.freeze(['Domain/OAuth', 'wiring', 'WS3', '#83', '#165']);

const SHA40 = /^[0-9a-f]{40}$/i;
// Attributable signoff evidence is a specific review or comment anchor on this
// repository: #pullrequestreview-…, #issuecomment-…, #discussion_r… or a files
// view #r… pointer. A PR or issue landing page shows discussion, not approval,
// and never satisfies this pattern.
const SPECIFIC_REVIEW_EVIDENCE =
  /^https:\/\/github\.com\/mitchelldawkinsjr\/launch-and-own\/(?:pull|issues)\/\d+(?:\/files)?#(?:pullrequestreview-\d+|discussion_r\d+|issuecomment-\d+|r\d+)$/;

const finding = (input) => Object.freeze({
  id: input.id,
  area: input.area,
  severity: input.severity,
  status: input.status,
  owner: input.owner,
  summary: input.summary,
  evidence: Object.freeze([...input.evidence]),
  remediation: input.remediation,
  requiredBefore: input.requiredBefore
});

export const REVIEW_FINDINGS = Object.freeze([
  finding({
    id: 'cf-base-ahead-of-need',
    area: 'least-privilege-grants',
    severity: 'high',
    status: 'open',
    owner: 'Domain/OAuth',
    summary: 'The ordinary Cloudflare sign-in grant already contains zone read, DNS read and all Email Routing scopes before the owner asks for a domain or email feature.',
    evidence: ['onboarding/wrangler.jsonc', 'onboarding/worker.mjs', 'src/ws1-baseline/inventory.mjs', 'docs/contracts/WS1-BASELINE.md'],
    remediation: 'Keep launch on account-settings.read/write, page.read/write and offline_access. Request zone.read, dns.read and Email Routing scopes only through purpose=domain or purpose=email_routing after an explicit owner action.',
    requiredBefore: 'Enabling custom domain, Email Routing or redirects for a customer.'
  }),
  finding({
    id: 'github-administration-broader',
    area: 'least-privilege-grants',
    severity: 'medium',
    status: 'open',
    owner: 'Domain/OAuth',
    summary: 'The baseline records repository_creation:write or administration:write. Administration is broader than creating one repository.',
    evidence: ['docs/contracts/WS1-BASELINE.md', 'docs/HANDOFF_DOMAIN_OAUTH.md', 'src/ws3-security/scopes.mjs'],
    remediation: 'Confirm the live GitHub App accepts repository_creation:write and remove administration:write from the requested permission set. Keep installation limited to selected repositories.',
    requiredBefore: 'Recording the GitHub App permission set as least-privilege.'
  }),
  finding({
    id: 'workers-admin-no-narrower',
    area: 'least-privilege-grants',
    severity: 'medium',
    status: 'accepted',
    owner: 'Domain/OAuth',
    summary: 'Cloudflare has no narrower Worker-upload scope than workers-scripts.admin. The risk is contained by purpose-scoped incremental consent and an exact script, binding and approval digest.',
    evidence: ['onboarding/wrangler.jsonc', 'pipeline/customer-form-worker.mjs', 'assistant/worker.mjs', 'src/ws3-security/scopes.mjs'],
    remediation: 'Keep workers-scripts.admin out of ordinary sign-in. Bind the reviewed source digest, bindings, Worker name and account in the approval.',
    requiredBefore: 'Forms or assistant activation.'
  }),
  finding({
    id: 'forms-and-assistant-incremental',
    area: 'least-privilege-grants',
    severity: 'low',
    status: 'verified',
    owner: 'WS3',
    summary: 'd1.write, workers-scripts.admin and ai.write are already requested only through purpose=forms or purpose=assistant, never at sign-in.',
    evidence: ['onboarding/worker.mjs', 'onboarding/assistant-setup.mjs', 'onboarding/migrations/0014_forms_incremental_consent.sql'],
    remediation: 'Preserve the purpose gate and the stored cloudflare_forms_grant / cloudflare_assistant_grant flags.',
    requiredBefore: 'No further action for the current beta.'
  }),
  finding({
    id: 'live-fence-before-write',
    area: 'tenant-fencing',
    severity: 'high',
    status: 'open',
    owner: 'wiring',
    summary: 'WS2 binds a stored tenant fence, but a stored fence is not live evidence. The adapter path must re-check the authenticated owner, account, site, authorization epoch, grant scopes and deterministic resource identity before every write.',
    evidence: ['src/ws2-provisioning/identity.mjs', 'src/ws3-security/fencing.mjs', 'onboarding/launch-jobs.mjs'],
    remediation: 'Call verifyLiveFence and then buildWritePermit immediately before invokeAdapter. Refuse with the returned stable code; never downgrade a mismatch to a warning.',
    requiredBefore: 'Any provider write through the WS2 adapter.'
  }),
  finding({
    id: 'authorization-epoch-invalidates',
    area: 'tenant-fencing',
    severity: 'low',
    status: 'verified',
    owner: 'WS3',
    summary: 'Reconnecting or changing the Cloudflare account increments authorization_epoch, and launch jobs, option executions and the fallback Pages token are fenced to that epoch.',
    evidence: ['onboarding/worker.mjs', 'onboarding/migrations/0004_launch_jobs.sql', 'onboarding/pages-access.mjs'],
    remediation: 'Keep every write bound to the approved epoch and re-read it after every async provider boundary.',
    requiredBefore: 'No further action for the current beta.'
  }),
  finding({
    id: 'session-credential-one-hour',
    area: 'credential-lifetime',
    severity: 'low',
    status: 'verified',
    owner: 'Domain/OAuth',
    summary: 'Provider grants are sealed in an encrypted session row and the owner session expires after one hour. Refresh tokens rotate one at a time under a 30-second lease; OAuth state expires in ten minutes and is consumed once.',
    evidence: ['onboarding/token-lifecycle.mjs', 'onboarding/worker.mjs', 'onboarding/crypto.mjs'],
    remediation: 'Preserve the one-hour session, one-time state consumption and refresh lease. Do not add a long-lived central token store.',
    requiredBefore: 'No further action for the current beta.'
  }),
  finding({
    id: 'encryption-key-rotation',
    area: 'credential-lifetime',
    severity: 'medium',
    status: 'open',
    owner: 'Domain/OAuth',
    summary: 'Session grants are protected by one TOKEN_ENCRYPTION_KEY with no key version or rotation runbook. Rotating it without a migration would make every active session unreadable.',
    evidence: ['onboarding/crypto.mjs', 'onboarding/wrangler.jsonc', 'src/ws3-security/credentials.mjs'],
    remediation: 'Add a key-version identifier to the sealed payload and a staged rotation runbook before general availability. Until then, treat key rotation as an owner-approved maintenance event.',
    requiredBefore: 'Public GA or any claim of production key rotation.'
  }),
  finding({
    id: 'pages-fallback-session-bound',
    area: 'no-durable-central-credentials',
    severity: 'low',
    status: 'accepted',
    owner: 'Domain/OAuth',
    summary: 'The optional fallback Pages token is customer-issued but encrypted, expires with the one-hour owner session, is limited to read or edit mode and is used only on the selected account Pages prefix.',
    evidence: ['onboarding/pages-access.mjs', 'onboarding/migrations/0011_cloudflare_pages_access.sql', 'src/ws3-security/credentials.mjs'],
    remediation: 'Keep the token session-bound and path-restricted. Delete it on sign-out and when the authorization epoch changes. Do not add a refresh path.',
    requiredBefore: 'No further action while the fallback stays session-scoped.'
  }),
  finding({
    id: 'approval-consumption-atomic',
    area: 'replay',
    severity: 'high',
    status: 'open',
    owner: 'wiring',
    summary: 'WS2 approvals are single-use by contract, but a digest check alone is not replay protection. The wiring stream must consume the approval once to start the exact approved execution, then issue one permit per approved operation.',
    evidence: ['src/ws2-provisioning/approval.mjs', 'docs/contracts/IMPORTED_SITE_CONTRACTS.md', 'src/ws3-security/executions.mjs'],
    remediation: 'Use one D1 unique row per approvalId to start one execution, then one unique row per execution operation/permitId. Consume the approval at execution start and refuse a second execution with approval_consumed.',
    requiredBefore: 'Any provisioning approval that can reach a provider write.'
  }),
  finding({
    id: 'write-permit-single-use',
    area: 'replay',
    severity: 'high',
    status: 'open',
    owner: 'wiring',
    summary: 'The WS3 permit binds one approved execution, operation identity and live fence for at most five minutes. It only prevents replay if the wiring stream consumes it atomically immediately before the adapter call.',
    evidence: ['src/ws3-security/permits.mjs', 'src/ws3-security/executions.mjs', 'src/ws2-provisioning/adapter.mjs', 'docs/contracts/WS2-PROVISIONING.md'],
    remediation: 'Verify the permit, insert its permitId into a unique ledger and only then call invokeAdapter. A failed write keeps the receipt unknown; a second call needs a new reviewed decision, not the old permit.',
    requiredBefore: 'Any provider write through the WS2 adapter.'
  }),
  finding({
    id: 'oauth-state-one-time',
    area: 'replay',
    severity: 'low',
    status: 'verified',
    owner: 'Domain/OAuth',
    summary: 'OAuth state is bound to the login cookie and PKCE verifier, stored hashed, and consumed by one atomic update that refuses a second callback.',
    evidence: ['onboarding/worker.mjs', 'pipeline/cloudflare-oauth.mjs'],
    remediation: 'Keep state single-use and bound to the same browser. Never accept a callback state without the binding hash.',
    requiredBefore: 'No further action for the current beta.'
  }),
  finding({
    id: 'logout-local-first',
    area: 'revocation',
    severity: 'low',
    status: 'verified',
    owner: 'Domain/OAuth',
    summary: 'Sign-out deletes the local session before calling either provider, clears both cookies and reports an unconfirmed provider revocation instead of claiming success.',
    evidence: ['onboarding/worker.mjs', 'onboarding/revoke-connections.mjs', 'src/ws3-security/revocation.mjs'],
    remediation: 'Preserve the local-first order and the honest unconfirmed outcome. Fence queued attempts before returning.',
    requiredBefore: 'No further action for the current beta.'
  }),
  finding({
    id: 'revocation-unconfirmed',
    area: 'revocation',
    severity: 'medium',
    status: 'accepted',
    owner: 'Domain/OAuth',
    summary: 'A provider outage can leave a remote grant unrevolved even though the local session is gone. The product must say so and must never retry with the deleted credential.',
    evidence: ['onboarding/revoke-connections.mjs', 'src/ws3-security/revocation.mjs'],
    remediation: 'Show the unconfirmed provider in owner language, retry only from a fresh session, and keep the local session deleted.',
    requiredBefore: 'No further action; the unconfirmed state is explicit.'
  }),
  finding({
    id: 'forms-cost-gate',
    area: 'provider-plan-limits',
    severity: 'low',
    status: 'accepted',
    owner: 'Domain/OAuth',
    summary: 'Forms already bind a separate #89 cost/privacy gate to the job, owner, account, project and exact limits. A budget digest alone is not that gate.',
    evidence: ['pipeline/forms-cost-privacy-approval.mjs', 'onboarding/migrations/0008_forms_cost_privacy_approvals.sql', 'docs/FORMS_COST_PRIVACY_APPROVAL.md'],
    remediation: 'Keep the two gates separate and require both the stored cost/privacy row and the operator execution grant.',
    requiredBefore: 'Forms activation.'
  }),
  finding({
    id: 'zip-cpu-free-limit',
    area: 'provider-plan-limits',
    severity: 'high',
    status: 'open',
    owner: 'wiring',
    summary: 'A 5.19 MiB ZIP upload used 95 ms of CPU in owner QA, while Workers Free allows 10 ms per invocation. A ZIP that fits the size limit can still fail on a Free account.',
    evidence: ['docs/OPTIONAL_SERVICE_BUDGETS.md', 'docs/contracts/WS1-BASELINE.md', 'src/ws3-security/cost.mjs'],
    remediation: 'Run assessZipCpu against fresh plan evidence before upload, offer a smaller archive or a paid-plan explanation, and fail closed with a truthful plan-limit state.',
    requiredBefore: 'Claiming ZIP launch works for every Free-plan owner.'
  }),
  finding({
    id: 'r2-separate-subscription',
    area: 'provider-plan-limits',
    severity: 'low',
    status: 'accepted',
    owner: 'Domain/OAuth',
    summary: 'R2 needs a separate customer subscription even inside the included Standard allowance. The platform ZIP staging bucket must never become a customer data bucket.',
    evidence: ['docs/OPTIONAL_SERVICE_BUDGETS.md', 'onboarding/zip-artifacts.mjs'],
    remediation: 'Keep the platform staging bucket separate. Require an explicit R2 subscription fact before any customer bucket is proposed.',
    requiredBefore: 'Any customer R2 feature.'
  }),
  finding({
    id: 'forms-data-customer-d1',
    area: 'privacy-retention',
    severity: 'low',
    status: 'verified',
    owner: 'WS3',
    summary: 'Contact-form submissions belong in the dedicated customer D1 and the customer form Worker; the onboarding database is explicitly excluded. Retention is bounded to 1-365 days with time-bound deletion.',
    evidence: ['docs/FORMS_COST_PRIVACY_APPROVAL.md', 'docs/CUSTOMER_FORM_WORKER.md', 'pipeline/forms-abuse-limits.mjs', 'src/ws3-security/privacy.mjs'],
    remediation: 'Keep the dedicated database and the onboarding-database exclusion. Enforce the retention cron and export path.',
    requiredBefore: 'Forms activation.'
  }),
  finding({
    id: 'assistant-data-customer',
    area: 'privacy-retention',
    severity: 'low',
    status: 'verified',
    owner: '#165',
    summary: 'Assistant conversations and approval history stay in the customer D1. Launch & Own has no runtime role and holds no assistant credential or conversation copy.',
    evidence: ['docs/design/personal-assistant/threat-model.md', 'docs/design/personal-assistant/adr-002-github-credential-model.md', 'assistant/UNINSTALL.md'],
    remediation: 'Keep the assistant a relocated consumer of the shared edit/preview/PR modules. Do not add a central conversation store.',
    requiredBefore: 'Assistant GA.'
  }),
  finding({
    id: 'analytics-consent',
    area: 'explicit-consent',
    severity: 'medium',
    status: 'open',
    owner: 'wiring',
    summary: 'Visitor insights is on by default for a new launch. It is disclosed in the site approval, but the owner-facing copy must still name the analytics choice, the provider and the privacy limit.',
    evidence: ['docs/POST_LAUNCH_ANALYTICS.md', 'pipeline/web-analytics.mjs', 'src/ws2-provisioning/manifest.mjs'],
    remediation: 'Show the analytics fact in the exact approval envelope, allow the launch toggle, and never infer consent from a stored default.',
    requiredBefore: 'Analytics being described as an owner-approved launch default.'
  }),
  finding({
    id: 'scope-consent-copy',
    area: 'explicit-consent',
    severity: 'medium',
    status: 'open',
    owner: 'wiring',
    summary: 'A provider OAuth screen is necessary but not the service consent. The wiring stream must show the exact site, account, service, scopes, manual steps, cost and privacy limits before approval.',
    evidence: ['src/ws3-security/scopes.mjs', 'src/ws3-security/cost.mjs', 'src/ws3-security/privacy.mjs', 'docs/POST_LAUNCH_OPTIONS_APPROVALS.md'],
    remediation: 'Render scopeConsentCopy, costConsentCopy and privacyConsentCopy on the review screen, record their three digests beside the approval id, and re-check them before issuing a write permit. Do not widen the WS2 approval envelope without a version bump.',
    requiredBefore: 'Any optional service activation.'
  }),
  finding({
    id: 'assistant-no-central-key',
    area: 'no-durable-central-credentials',
    severity: 'low',
    status: 'verified',
    owner: '#165',
    summary: 'The customer-owned assistant uses a customer-created GitHub App; the private key stays in the customer Worker or a customer-controlled local exchange. Launch & Own has nothing durable to hold or revoke.',
    evidence: ['docs/design/personal-assistant/adr-002-github-credential-model.md', 'docs/design/personal-assistant/threat-model.md'],
    remediation: 'Keep the A3 local exchange as the default. Reject a central key exchange even if it simplifies setup.',
    requiredBefore: 'Assistant M2 acceptance.'
  }),
  finding({
    id: 'previews-public-ack',
    area: 'privacy-retention',
    severity: 'medium',
    status: 'accepted',
    owner: 'Domain/OAuth',
    summary: 'Cloudflare Pages preview deployments are public by default and the current OAuth grant cannot inspect Access. The implementation returns no URL and claims no protection.',
    evidence: ['docs/PAGES_PR_PREVIEW_SAFETY.md', 'pipeline/pages-pr-preview.mjs', 'src/ws1-baseline/inventory.mjs'],
    remediation: 'Keep the public-exposure acknowledgement, do not enable previews through a read-only verifier, and require a separate Access pilot before claiming protected previews.',
    requiredBefore: 'Any protected-preview claim.'
  })
]);

export const CONTRACT_SCOPE = deepFreeze({
  name: 'WS3-SECURITY',
  contract: 'security and cost',
  versions: Object.freeze({
    scope: 1,
    credential: 1,
    fence: 1,
    execution: 1,
    permit: 2,
    cost: 1,
    privacy: 1,
    revocation: 1
  }),
  areas: REVIEW_AREAS
});

export function contractDigest() {
  return digestOf({
    v: REVIEW_VERSION,
    kind: 'launch-and-own-security-contract-scope',
    ...CONTRACT_SCOPE,
    findings: REVIEW_FINDINGS.map(item => ({
      id: item.id,
      status: item.status,
      remediation: item.remediation,
      requiredBefore: item.requiredBefore
    }))
  });
}

// Signoff state for the exact contract. The record is deliberately honest: an
// in-branch record cannot approve itself, and the PR landing page shows only
// SEOS reviews of this work, not a Domain/OAuth owner approval. Until the
// accountable owner records an attributable signoff on a specific review or
// comment, this stays pending and M0 is not ready.
export const CONTRACT_APPROVAL = deepFreeze({
  required: true,
  approved: false,
  approvedBy: null,
  role: 'Domain/OAuth accountable owner (#2)',
  approvedAt: null,
  evidence: null,
  reviewedSha: null,
  // Literal, not recomputed: this names the exact contract artifact awaiting
  // signoff. Changing a finding or its disposition invalidates this record
  // until the owner approves the revised artifact.
  contractDigest: 'a3d94776c3cccf1400c9040e4ed9d23aca4c5a5314986062d372797b7bdf62c6',
  signoffRequired: 'An attributable signoff by the accountable Domain/OAuth owner: a GitHub review or comment on PR #262 that names the reviewed commit SHA or this contract digest. The PR landing page is not signoff evidence, and an in-branch record cannot approve itself.',
  note: 'Pending. The PR #262 discussion contains only SEOS changes-requested reviews of this work; no Domain/OAuth owner has approved the revised contract. Close this only with recordDomainOauthSignoff once the owner review or comment exists. M0 stays not ready until then.'
});

export const DOMAIN_OAUTH_SIGNOFF = CONTRACT_APPROVAL;

// The only supported way to complete the signoff record. It refuses a bare PR
// landing page and requires the exact artifact identity, so a future signoff
// cannot repeat the self-approval this record replaced. The returned record is
// a value; installing it into CONTRACT_APPROVAL is a reviewed commit, not a
// runtime decision.
export function recordDomainOauthSignoff({
  approvedBy, approvedAt, evidence, reviewedSha = null
} = {}) {
  if (typeof approvedBy !== 'string' || approvedBy.trim().length < 3) {
    fail('approver_missing', 'The signoff needs the accountable Domain/OAuth owner');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(approvedAt ?? '')) {
    fail('approval_date_missing', 'The signoff needs its attributable date');
  }
  if (typeof evidence !== 'string' ||
      !evidence.startsWith('https://github.com/mitchelldawkinsjr/launch-and-own/')) {
    fail('approval_evidence_missing', 'The signoff must cite repository evidence');
  }
  if (!SPECIFIC_REVIEW_EVIDENCE.test(evidence)) {
    fail('approval_evidence_not_specific',
      'The signoff must cite the specific approving review or comment, not the PR landing page');
  }
  if (reviewedSha !== null && !SHA40.test(reviewedSha)) {
    fail('approval_artifact_unidentified',
      'The signoff must name a full 40-hex commit SHA or omit it to approve the exact contract digest');
  }
  return deepFreeze({
    ...CONTRACT_APPROVAL,
    approved: true,
    approvedBy: approvedBy.trim(),
    approvedAt,
    evidence,
    reviewedSha: reviewedSha === null ? null : reviewedSha.toLowerCase(),
    contractDigest: contractDigest(),
    note: 'Domain/OAuth owner signoff of the WS3 security and cost contract, identified by contractDigest and reviewedSha and cited to the approving review or comment. This approves the contract only; it does not authorize a provider scope change or a production write.'
  });
}

// Codes that make a signoff record invalid as approval evidence. A record may
// claim approved: true and still be refused here, so reporting M0 ready
// requires the record to validate, not just to assert itself.
const SIGNOFF_PROBLEM_CODES = new Set([
  'contract_approval_required',
  'contract_signoff_pending',
  'approval_role_missing',
  'approval_artifact_unidentified',
  'approval_contract_changed',
  'approver_missing',
  'approval_date_missing',
  'approval_evidence_missing',
  'approval_evidence_not_specific'
]);

export function reviewSummary(approval = CONTRACT_APPROVAL) {
  const byStatus = Object.fromEntries(REVIEW_STATUSES.map(status => [status, 0]));
  const bySeverity = Object.fromEntries(REVIEW_SEVERITIES.map(severity => [severity, 0]));
  for (const item of REVIEW_FINDINGS) {
    byStatus[item.status] += 1;
    bySeverity[item.severity] += 1;
  }
  const covered = new Set(REVIEW_FINDINGS.map(item => item.area));
  const missingAreas = REVIEW_AREAS.filter(area => !covered.has(area));
  const signoffValid = approval.approved === true &&
    !validateReview(approval).some(problem => SIGNOFF_PROBLEM_CODES.has(problem.code));
  return deepFreeze({
    v: REVIEW_VERSION,
    kind: REVIEW_KIND,
    reviewedAt: REVIEWED_AT,
    status: signoffValid ? 'approved' : 'signoff_pending',
    approved: signoffValid,
    approvedBy: approval.approvedBy ?? null,
    approvedAt: approval.approvedAt ?? null,
    approvalEvidence: approval.evidence ?? null,
    reviewedSha: approval.reviewedSha ?? null,
    contractDigest: approval.contractDigest,
    signoffPending: !signoffValid,
    signoffRequired: approval.signoffRequired ?? null,
    findingCount: REVIEW_FINDINGS.length,
    byStatus,
    bySeverity,
    missingAreas,
    openFindings: REVIEW_FINDINGS.filter(item => item.status === 'open').map(item => item.id),
    readyForDomainReview: missingAreas.length === 0,
    readyForM0: signoffValid && missingAreas.length === 0,
    readyForActivation: false
  });
}

export function unresolvedFindings() {
  return Object.freeze(REVIEW_FINDINGS.filter(item => item.status === 'open'));
}

export function findingsForArea(area) {
  if (!REVIEW_AREAS.includes(area)) return Object.freeze([]);
  return Object.freeze(REVIEW_FINDINGS.filter(item => item.area === area));
}

export function validateReview(approval = CONTRACT_APPROVAL) {
  const problems = [];
  const add = (code, detail) => problems.push(Object.freeze({ code, detail }));
  const ids = new Set();
  for (const item of REVIEW_FINDINGS) {
    if (ids.has(item.id)) add('duplicate_finding', item.id);
    ids.add(item.id);
    if (!REVIEW_AREAS.includes(item.area)) add('unknown_area', item.id + ': ' + item.area);
    if (!REVIEW_STATUSES.includes(item.status)) add('unknown_status', item.id);
    if (!REVIEW_SEVERITIES.includes(item.severity)) add('unknown_severity', item.id);
    if (!REVIEW_OWNERS.includes(item.owner)) add('unknown_owner', item.id + ': ' + item.owner);
    if (!Array.isArray(item.evidence) || item.evidence.length === 0) add('evidence_missing', item.id);
    if (typeof item.summary !== 'string' || item.summary.length < 40) add('summary_too_short', item.id);
    if (typeof item.remediation !== 'string' || item.remediation.length < 20) add('remediation_missing', item.id);
    if (typeof item.requiredBefore !== 'string' || item.requiredBefore.length < 5) {
      add('required_before_missing', item.id);
    }
  }
  for (const area of REVIEW_AREAS) {
    if (!REVIEW_FINDINGS.some(item => item.area === area)) add('area_uncovered', area);
  }
  if (approval.required !== true) {
    add('contract_approval_required', 'M0 needs an explicit contract approval record');
  }
  if (typeof approval.role !== 'string' ||
      !approval.role.toLowerCase().includes('domain/oauth')) {
    add('approval_role_missing', 'The signoff record must name the Domain/OAuth accountable owner role');
  }
  // The record must identify the exact artifact: the contract digest, and when a
  // SHA is recorded it must be a full commit SHA.
  if (typeof approval.contractDigest !== 'string' || !isDigest(approval.contractDigest)) {
    add('approval_artifact_unidentified',
      'The signoff record must name the reviewed SHA or the exact contract digest');
  } else if (approval.contractDigest !== contractDigest()) {
    add('approval_contract_changed', 'The approval does not cover the current contract');
  }
  if (approval.reviewedSha !== null && approval.reviewedSha !== undefined &&
      !SHA40.test(approval.reviewedSha)) {
    add('approval_artifact_unidentified', 'The recorded reviewed SHA is not a full commit SHA');
  }
  if (approval.approved === true) {
    if (typeof approval.approvedBy !== 'string' || approval.approvedBy.length < 3) {
      add('approver_missing', 'The contract approval needs an accountable owner');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(approval.approvedAt ?? '')) {
      add('approval_date_missing', 'The contract approval needs an attributable date');
    }
    if (typeof approval.evidence !== 'string' ||
        !approval.evidence.startsWith('https://github.com/mitchelldawkinsjr/launch-and-own/')) {
      add('approval_evidence_missing', 'The contract approval needs attributable repository evidence');
    } else if (!SPECIFIC_REVIEW_EVIDENCE.test(approval.evidence)) {
      add('approval_evidence_not_specific',
        'The contract approval must cite the specific approving review or comment, not the PR landing page');
    }
  } else {
    add('contract_signoff_pending',
      'The security contract has no attributable Domain/OAuth signoff yet');
  }
  return Object.freeze(problems);
}

export const DOMAIN_OAUTH_REVIEW = deepFreeze({
  v: REVIEW_VERSION,
  kind: REVIEW_KIND,
  reviewedAt: REVIEWED_AT,
  areas: REVIEW_AREAS,
  scope: CONTRACT_SCOPE,
  findings: REVIEW_FINDINGS,
  signoff: CONTRACT_APPROVAL
});
