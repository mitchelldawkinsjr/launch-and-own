#!/usr/bin/env node
// Runnable start entry for the site-spec package scaffold (M2, hub #313).
//
// Thin Node adapter that verifies the package entry point, config and router
// load and prints a JSON readiness summary. It implements no feature behavior.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_CONFIG } from './config.mjs';
import { router } from './src/router.mjs';
import * as entry from './index.mjs';

export function startStatus() {
  return Object.freeze({
    schema: 'launch-and-own/site-spec-start',
    version: 1,
    status: 'ready',
    package: PACKAGE_CONFIG.name,
    configSchema: PACKAGE_CONFIG.schema,
    entryPoint: PACKAGE_CONFIG.entryPoint,
    routerSchema: router.schema,
    areas: router.listAreas(),
    designSystemLoaded: typeof entry.createDesignSystem === 'function'
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(startStatus(), null, 2));
}
