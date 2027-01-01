// Site-spec package source entry point (M2/M3/M4/M5/M6, hub #313).
//
// Re-exports package config, the unchanged area router, the six M2
// implementation slices (docs/M2_ENGINE_WIRING.md), the seven M3 website
// catalog slices (docs/M3_CATALOG_WIRING.md), the five M4 industry preset,
// multi-page, local catalog/preview, QA and independent-review slices
// (docs/M4_WEBSITE_WIRING.md) and the six M5 verification, security,
// brief-adapter, deterministic preview, standalone export and contact slices
// (docs/M5_WEBSITE_WIRING.md) and the M6 integration QA, adversarial review,
// owner review handoff and owner acceptance gate slices wired by the M6 stream
// (docs/M6_WEBSITE_WIRING.md). WS30's Node-only review stays on the ./ws30
// subpath so this root entry never loads a Node built-in.
// The router stays empty with no routed mounts; each slice remains a pure ESM
// library entry point with Node-only adapters kept outside the shared core.

export * from '../config.mjs';
export * from './router.mjs';
export * from './ws5-implement/index.mjs';
export * from './ws6-implement/index.mjs';
export * from './ws7-implement/index.mjs';
export * from './ws8-implement/index.mjs';
export * from './ws9-compose/index.mjs';
export * from './ws10-independent/index.mjs';
export * from './ws11-confirm/index.mjs';
export * from './ws12-shell/index.mjs';
export * from './ws13-service/index.mjs';
export * from './ws14-trust/index.mjs';
export * from './ws15-conversion/index.mjs';
export * from './ws16-people/index.mjs';
export * from './ws17-registry/index.mjs';
export * from './ws18-industry/index.mjs';
export * from './ws19-multi/index.mjs';
export * from './ws20-local/index.mjs';
export * from './ws21-run/index.mjs';
export * from './ws22-independent/index.mjs';
export * from './ws23-verify/index.js';
export * from './ws24-security/index.js';
export * from './ws25-approved/index.js';
export * from './ws26-deterministic/index.js';
export * from './ws27-standalone/index.js';
export * from './ws28-contact/index.js';
export * from './ws29-integration/index.js';
export * from './ws31-write/index.js';
export * from './ws32-owner/index.js';
