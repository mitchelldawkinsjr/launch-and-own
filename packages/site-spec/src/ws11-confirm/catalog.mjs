// WS11 deterministic confirmation catalog (hub #313).
//
// Summarizes the accepted M2 baseline, confirmed conventions, final original
// appearance direction, stream path assignments, 35-variant / 18-family
// catalog completion matrix and pending owner approval gate. Pure ESM: no Node
// built-ins, filesystem, network or callbacks.

import {
  WS11_APPEARANCE_DIRECTION,
  WS11_CI_INTEGRATION,
  WS11_CATALOG_SCHEMA,
  WS11_CATALOG_VERSION,
  WS11_CONTRACT,
  WS11_DEPENDENCIES,
  WS11_OWNER_APPROVAL_CONTRACT,
  WS11_PLAN_STATUS,
  WS11_STREAM_PATHS,
  WS11_WIRING_PATCH
} from './contract.mjs';
import {
  buildM2BaselineReport,
  computeBaselineDigest
} from './baseline.mjs';
import {
  collectM2ConventionObservations,
  confirmM2Conventions
} from './conventions.mjs';
import {
  buildCatalogCompletionMatrix,
  buildStreamPlan,
  validateStreamPathAssignments
} from './variants.mjs';
import {
  buildScopedPlan
} from './plan.mjs';

export function buildWs11Catalog({ repositoryEvidence = null } = {}) {
  const baseline = buildM2BaselineReport();
  const conventions = confirmM2Conventions(collectM2ConventionObservations(), repositoryEvidence);
  const matrix = buildCatalogCompletionMatrix({ foundationVariants: baseline.foundationVariants });
  const streams = buildStreamPlan();
  const pathValidation = validateStreamPathAssignments();
  const plan = baseline.ok && conventions.ok && pathValidation.ok
    ? buildScopedPlan({ baselineReport: baseline, conventionsReport: conventions, repositoryEvidence })
    : null;
  return Object.freeze({
    schema: WS11_CATALOG_SCHEMA,
    version: WS11_CATALOG_VERSION,
    contract: WS11_CONTRACT,
    dependencies: WS11_DEPENDENCIES,
    acceptedVersions: baseline.acceptedVersions,
    baseline: Object.freeze({
      schema: baseline.schema,
      version: baseline.version,
      ok: baseline.ok,
      status: baseline.status,
      digest: computeBaselineDigest(baseline),
      summary: baseline.summary,
      foundationVariants: baseline.foundationVariants,
      sections: Object.freeze({
        versions: Object.freeze({
          ok: baseline.sections.versions.ok,
          checkCount: baseline.sections.versions.checkCount,
          failed: baseline.sections.versions.failed
        }),
        variants: Object.freeze({
          ok: baseline.sections.variants.ok,
          checkCount: baseline.sections.variants.checkCount,
          failed: baseline.sections.variants.failed
        })
      })
    }),
    conventions: Object.freeze({
      schema: conventions.schema,
      version: conventions.version,
      ok: conventions.ok,
      status: conventions.status,
      contract: conventions.contract,
      summary: conventions.summary,
      sections: conventions.sections
    }),
    appearanceDirection: WS11_APPEARANCE_DIRECTION,
    catalogMatrix: matrix,
    streams,
    pathAssignments: Object.freeze({
      ownedGlobs: WS11_CONTRACT.boundaries.ownedGlobs,
      streamPaths: WS11_STREAM_PATHS,
      validation: pathValidation
    }),
    ownerApproval: WS11_OWNER_APPROVAL_CONTRACT,
    planSummary: plan
      ? Object.freeze({
        schema: plan.schema,
        version: plan.version,
        status: WS11_PLAN_STATUS,
        scope: plan.scope,
        planDigest: plan.planDigest,
        canSelfApprove: false,
        pendingOwnerApproval: true
      })
      : null,
    wiring: Object.freeze({
      patch: WS11_WIRING_PATCH,
      ci: WS11_CI_INTEGRATION
    }),
    boundaries: WS11_CONTRACT.boundaries
  });
}
