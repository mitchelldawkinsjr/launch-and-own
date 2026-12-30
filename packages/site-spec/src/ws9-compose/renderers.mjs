// WS9 combined renderer map (M2 hub #313, work thread #335).
//
// Reuses the five WS7 original renderers and the five WS8 original renderers
// without forking markup. Explicit overrides are accepted only for the ten
// supported ids and must be functions. Pure ESM.

import {
  WS7_RENDERERS,
  WS7_RENDERER_IDS
} from '../ws7-implement/index.mjs';
import {
  WS8_MODULE_RENDERERS,
  WS8_RENDERER_IDS
} from '../ws8-implement/index.mjs';
import { WS9_SUPPORTED_MODULE_SET } from './contract.mjs';

export const WS9_RENDERERS = Object.freeze({
  ...WS7_RENDERERS,
  ...WS8_MODULE_RENDERERS
});

export const WS9_RENDERER_IDS = Object.freeze([
  ...WS7_RENDERER_IDS,
  ...WS8_RENDERER_IDS
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function resolveWs9Renderers(overrides) {
  const resolved = Object.create(null);
  for (const [id, renderer] of Object.entries(WS9_RENDERERS)) {
    resolved[id] = renderer;
  }
  if (overrides !== undefined) {
    let entries;
    if (overrides instanceof Map) entries = [...overrides.entries()];
    else if (isPlainObject(overrides)) entries = Object.entries(overrides);
    else throw new TypeError('renderers must be a Map or plain object of WS9 module id -> function');
    for (const [id, renderer] of entries) {
      if (!WS9_SUPPORTED_MODULE_SET.has(id)) {
        throw new TypeError('Renderer override is outside the WS9 module scope: ' + String(id));
      }
      if (typeof renderer !== 'function') {
        throw new TypeError('Each WS9 renderer override must be a function');
      }
      resolved[id] = renderer;
    }
  }
  return Object.freeze(resolved);
}
