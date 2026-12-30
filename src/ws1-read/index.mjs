// WS1-READ — read-only baseline and architecture decision record (hub #313).
//
// Pure exports only: no route, no provider call, no credential read, no runtime
// import by onboarding/worker.mjs. Verification: tests/ws1-read-check.mjs

export {
  BASELINE_VERSION,
  BASELINE_DATE,
  BASELINE_COMMIT,
  HUB_ISSUE,
  EVIDENCE_FIXTURE,
  REPRESENTATIVE_FIXTURE,
  REPRESENTATIVE_INPUT,
  SCOPE,
  SITE_SPEC,
  RENDER_PIPELINE,
  IMPORT_EXPORT,
  PREVIEW_BOUNDARIES,
  COMPATIBILITY_RISKS,
  EXISTING_TESTS,
  OWNERSHIP,
  ADR,
  findPreview,
  findRisk,
  findTest,
  summarizeBaseline,
  renderMarkdownSummary
} from './baseline.mjs';
