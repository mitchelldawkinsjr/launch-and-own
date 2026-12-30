// Site-spec package area router skeleton (M2 scaffold, hub #313).
//
// Feature slices fill src/<area>/ and register their public surface here (or
// are re-exported from src/index.mjs). The scaffold registers no areas and
// implements no feature behavior.

import { PACKAGE_CONFIG } from '../config.mjs';

export const ROUTER_SCHEMA = 'launch-and-own/site-spec-router';
export const ROUTER_VERSION = 1;
const AREA_NAME = /^[a-z][a-z0-9-]*$/;

export function createRouter(areas = PACKAGE_CONFIG.areas) {
  if (!Array.isArray(areas)) {
    throw new TypeError('router areas must be an array');
  }
  const entries = new Map();
  for (const entry of areas) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TypeError('router area entry must be an object');
    }
    const { id, mount } = entry;
    if (typeof id !== 'string' || !AREA_NAME.test(id)) {
      throw new TypeError('router area id must match ' + AREA_NAME);
    }
    if (typeof mount !== 'function' && !(mount && typeof mount === 'object')) {
      throw new TypeError('router area mount must be a function or module namespace');
    }
    if (entries.has(id)) {
      throw new TypeError('duplicate router area: ' + id);
    }
    entries.set(id, mount);
  }
  return Object.freeze({
    schema: ROUTER_SCHEMA,
    version: ROUTER_VERSION,
    listAreas() {
      return [...entries.keys()].sort();
    },
    has(id) {
      return entries.has(id);
    },
    resolve(id) {
      return entries.get(id) ?? null;
    }
  });
}

export const router = createRouter();

export function listAreas() {
  return router.listAreas();
}

export function resolveArea(id) {
  return router.resolve(id);
}
