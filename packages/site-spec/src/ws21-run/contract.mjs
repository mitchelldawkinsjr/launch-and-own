// WS21 continuous QA / visual acceptance contract (M4 hub #313, work thread #382).
//
// Defines the deterministic QA matrix, browser audit viewports, WCAG 2.2 AA
// automated-check policy, independent visual review gate and evidence
// validators. Pure ESM: no Node built-ins, DOM globals or network calls.

export const WS21_SCHEMA = 'launch-and-own/ws21-qa';
export const WS21_VERSION = 1;
export const WS21_MATRIX_SCHEMA = 'launch-and-own/ws21-qa-matrix';
export const WS21_MATRIX_VERSION = 1;
export const WS21_BROWSER_SCHEMA = 'launch-and-own/ws21-browser-report';
export const WS21_BROWSER_VERSION = 1;
export const WS21_REVIEW_SCHEMA = 'launch-and-own/ws21-visual-review';
export const WS21_REVIEW_VERSION = 1;
export const WS21_VALIDATION_SCHEMA = 'launch-and-own/ws21-validation';
export const WS21_VALIDATION_VERSION = 1;
export const WS21_CI_SCHEMA = 'launch-and-own/ws21-ci-report';
export const WS21_CI_VERSION = 1;
export const WS21_CLI_SCHEMA = 'launch-and-own/ws21-cli';
export const WS21_CLI_VERSION = 1;
export const WS21_NOTICE =
  'WS21 QA evidence is automated and independent-review evidence for the bundled offline demos. It is not accessibility certification, owner acceptance, deployment or live-service acceptance.';

// Same responsive widths used by WS18/WS20 browser contracts.
export const WS21_VIEWPORTS = Object.freeze([
  Object.freeze({ id: 'mobile', width: 375, height: 900 }),
  Object.freeze({ id: 'tablet', width: 768, height: 1024 }),
  Object.freeze({ id: 'desktop', width: 1440, height: 1000 })
]);

// axe-core tag set targeting WCAG 2.2 AA. axe automated rules cannot certify
// conformance; keyboard, reduced-motion, overflow and manual visual review are
// separate checks below.
export const WS21_AXE_TAGS = Object.freeze([
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa'
]);

export const WS21_ACCESSIBILITY_TARGET = Object.freeze({
  standard: 'WCAG 2.2 AA',
  method: 'axe-core ' + WS21_AXE_TAGS.join(',') + ' automated checks plus keyboard, reduced-motion, overflow and visual review',
  certificationClaim: false,
  statement: 'Target WCAG 2.2 AA with automated and manual evidence. Automated checks do not constitute WCAG certification.'
});

export const WS21_BUNDLED_EXAMPLE_IDS = Object.freeze([
  'industry-nonprofit',
  'industry-home-services',
  'industry-wellness-creator',
  'industry-professional-services',
  'site-multi-page-fieldnote',
  'site-single-page-signal'
]);

export const WS21_INDUSTRY_DIRECTIONS = Object.freeze({
  nonprofit: Object.freeze({
    id: 'nonprofit',
    label: 'Nonprofit',
    visualDirection: 'Warm editorial community journal: paper surfaces, bookish serif display, green accent, calm single-page narrative with story before programs.'
  }),
  'home-services': Object.freeze({
    id: 'home-services',
    label: 'Home services',
    visualDirection: 'Dark precision studio: mineral surfaces, geometric sans, compact grids, orange action accent and technical service/project metadata.'
  }),
  'wellness-creator': Object.freeze({
    id: 'wellness-creator',
    label: 'Wellness / creator',
    visualDirection: 'Dark warm editorial studio: deep green paper field, serif display, rose accent, generous prose measure and manual-only slider/carousel controls.'
  }),
  'professional-services': Object.freeze({
    id: 'professional-services',
    label: 'Professional services',
    visualDirection: 'Light precision studio: cool mineral surfaces, geometric sans, compact structured grids, navy accent and credential/pricing-first hierarchy.'
  })
});

export const WS21_LIMITS = Object.freeze({
  maxScreenshots: 300,
  maxReviewFindings: 120,
  maxNoteChars: 600,
  maxCommandOutputChars: 4000
});

export const WS21_CHECKS = Object.freeze([
  'statusOk',
  'noHorizontalOverflow',
  'noBrokenHeadingWords',
  'noNarrowHeadingColumns',
  'noConsoleErrors',
  'noPageErrors',
  'noRequestFailures',
  'noExternalRequests',
  'landmarks',
  'oneH1',
  'responsiveNavigation',
  'primaryCta',
  'keyboardFocus',
  'reducedMotion',
  'axeWcag22Aa'
]);

export const WS21_REQUIRED_NEGATIVE_CASES = Object.freeze([
  'ws18_branding_contrast',
  'ws18_unsupported_media_rights',
  'ws18_unknown_spec_key',
  'ws18_script_injection',
  'ws19_unsafe_route_slug',
  'ws19_tampered_route_plan',
  'ws19_script_injection',
  'ws20_executable_spec_value',
  'ws20_branding_contrast',
  'ws20_stale_preview_digest',
  'ws20_tampered_preview_file',
  'ws20_unknown_option_before_callback'
]);

export const WS21_CONTRACT = Object.freeze({
  schema: WS21_SCHEMA,
  version: WS21_VERSION,
  notice: WS21_NOTICE,
  viewports: WS21_VIEWPORTS,
  exampleIds: WS21_BUNDLED_EXAMPLE_IDS,
  accessibilityTarget: WS21_ACCESSIBILITY_TARGET,
  checks: WS21_CHECKS,
  negativeCases: WS21_REQUIRED_NEGATIVE_CASES,
  degreeOfIndependence:
    'Visual review is recorded by a separate reviewer identity from the implementer and bound to screenshot digests and the accepted catalog revision.'
});

export const WS21_DEPENDENCIES = Object.freeze({
  ws17: 'packages/site-spec/src/ws17-registry/index.mjs',
  ws18: 'packages/site-spec/src/ws18-industry/index.mjs',
  ws19: 'packages/site-spec/src/ws19-multi/index.mjs',
  ws20: 'packages/site-spec/src/ws20-local/index.mjs',
  browser: 'Playwright chromium devDependency at repository root (optional for offline pure tests)',
  axe: 'axe-core / @axe-core/playwright devDependency at repository root (optional for offline pure tests)'
});

export const WS21_WIRING_PATCH = Object.freeze([
  Object.freeze({
    file: 'packages/site-spec/src/index.mjs',
    change: 'Re-export WS21 pure API from ./ws21-run/index.mjs'
  }),
  Object.freeze({
    file: 'packages/site-spec/package.json',
    change: 'Add "./ws21": "./src/ws21-run/index.mjs" export and "ws21": "node ./src/ws21-run/cli.mjs" script'
  })
]);

export const WS21_CI_INTEGRATION = Object.freeze({
  siteSpecJob: 'packages/site-spec npm test discovers test/ws21-run/*.test.mjs; pure tests need no installed dependencies.',
  browserEvidence:
    'Full Playwright + axe-core run is opt-in locally/CI after npm ci and npx playwright install chromium: node packages/site-spec/test/ws21-run/browser-qa.mjs',
  existingSuites:
    'node packages/site-spec/src/ws21-run/run-checks.mjs runs npm --prefix packages/site-spec test and root npm test and records exact commands/status.'
});
