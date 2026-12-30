// Package entry point for the site-spec package (M2 scaffold, hub #313).
//
// The site-spec package is the isolated zero-dependency ESM boundary. The
// scaffold exposes package config and the empty area router under src/; the
// owner-approved WS4 design-system slice (work thread #328) remains exported
// under design-system/.

export * from './src/index.mjs';
export * from './design-system/index.mjs';
