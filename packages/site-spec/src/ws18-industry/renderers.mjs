// WS18 renderer table: reuses the exact WS17 reconciled renderer functions.
// No template, renderer or style is copied; optional overrides are accepted
// only for the 35 reviewed WS17 variant ids and must be functions.

import {
  WS17_RENDERERS,
  WS17_VARIANT_IDS,
  WS17_VARIANT_SET
} from '../ws17-registry/index.mjs';

export const WS18_RENDERERS = WS17_RENDERERS;
export const WS18_RENDERER_IDS = Object.freeze([...WS17_VARIANT_IDS]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveWs18Renderers(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS17_RENDERERS)) {
    resolved[id] = renderer;
  }
  if (overrides === undefined) return Object.freeze(resolved);
  let entries;
  if (overrides instanceof Map) entries = [...overrides.entries()];
  else if (isPlainObject(overrides)) entries = Object.entries(overrides);
  else throw new TypeError('renderers must be a Map or plain object mapping WS17 variant id -> function');
  for (const [id, renderer] of entries) {
    if (!WS17_VARIANT_SET.has(id)) {
      throw new TypeError('Renderer override is outside the WS17 catalog scope: ' + String(id));
    }
    if (typeof renderer !== 'function') {
      throw new TypeError('Each renderer override must be a function');
    }
    resolved[id] = renderer;
  }
  return Object.freeze(resolved);
}
