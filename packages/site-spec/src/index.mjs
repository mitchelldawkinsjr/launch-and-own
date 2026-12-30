// Site-spec package source entry point (M2 scaffold, hub #313).
//
// Feature slices fill src/<area>/ and are re-exported here (or registered with
// the area router) when implemented. The scaffold exposes only package config
// and the empty router.

export * from '../config.mjs';
export * from './router.mjs';
