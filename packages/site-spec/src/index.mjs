// Site-spec package source entry point (M2/M3, hub #313).
//
// Re-exports package config, the unchanged area router, the six M2
// implementation slices (docs/M2_ENGINE_WIRING.md) and the seven M3 website
// catalog slices wired by this stream (docs/M3_CATALOG_WIRING.md).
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
