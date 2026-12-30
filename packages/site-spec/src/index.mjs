// Site-spec package source entry point (M2, hub #313).
//
// Re-exports package config, the unchanged area router and the six owner-approved
// M2 implementation slices wired by the wiring stream (docs/M2_ENGINE_WIRING.md).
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
