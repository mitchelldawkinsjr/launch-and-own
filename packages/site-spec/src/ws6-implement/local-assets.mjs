import { sha256Hex } from '../../../../src/ws2-define/index.mjs';
import { utf8ByteLength } from '../../../../src/ws3-define/safety.mjs';
// WS6 local responsive assets (M2 hub #313, work thread #332).
//
// Frozen WS2 asset rules keep the uploaded/remote asset pipeline disabled and
// WS3 rendered-HTML allows no img/link/url()/remote asset references. WS6
// therefore provides local responsive visual assets as deterministic inline
// scoped CSS plus CSS-only responsive media frames rendered through the WS4
// primitives (16/9 desktop, 4/3 narrow, responsive grids, reduced motion).
// No file asset, network request or provider call is needed. Pure ESM.

import { BREAKPOINTS, RESPONSIVE_CONTRACT } from '../../design-system/index.mjs';
import {
  LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  LOCAL_RESPONSIVE_ASSETS_VERSION
} from './contract.mjs';

export const LOCAL_RESPONSIVE_ASSET_SCHEMA = 'launch-and-own/local-responsive-asset';
export const LOCAL_RESPONSIVE_ASSET_VERSION = 1;

export const LOCAL_RESPONSIVE_ASSET_CONTRACT = Object.freeze({
  schema: LOCAL_RESPONSIVE_ASSETS_SCHEMA,
  version: LOCAL_RESPONSIVE_ASSETS_VERSION,
  kind: 'css-only-responsive-frame',
  storage: 'shared-local-css',
  externalRequests: Object.freeze([]),
  fileAssets: Object.freeze([]),
  assetPipeline: 'disabled-pending-asset-contract',
  breakpoints: BREAKPOINTS,
  aspectRatio: Object.freeze({
    base: '4 / 3',
    medium: '16 / 9',
    wide: '16 / 9'
  }),
  grid: RESPONSIVE_CONTRACT.grid,
  touchTarget: RESPONSIVE_CONTRACT.touchTarget,
  reducedMotion: 'prefers-reduced-motion: reduce forces 0ms duration and removes transforms in scoped CSS',
  mediaMarkup:
    'renderMedia produces a labelled role="region" CSS-only frame with escaped alt/caption/label and no src attribute.',
  note:
    'Assets are local and network-free by construction. Uploaded/remote files remain refused by the frozen WS2/WS3 asset contract.'
});

export function createLocalAssetRecorder() {
  const items = [];
  return Object.freeze({
    record({ page, slot, instanceId, alt, label = null, caption = null } = {}) {
      if (typeof page !== 'string' || typeof slot !== 'string' || typeof instanceId !== 'string') {
        throw new TypeError('Local responsive asset requires page, slot and instanceId');
      }
      const entry = Object.freeze({
        schema: LOCAL_RESPONSIVE_ASSET_SCHEMA,
        version: LOCAL_RESPONSIVE_ASSET_VERSION,
        kind: LOCAL_RESPONSIVE_ASSET_CONTRACT.kind,
        page,
        slot,
        instanceId,
        alt: typeof alt === 'string' ? alt : '',
        label: typeof label === 'string' ? label : null,
        caption: typeof caption === 'string' ? caption : null,
        responsive: Object.freeze({
          breakpoints: LOCAL_RESPONSIVE_ASSET_CONTRACT.breakpoints,
          aspectRatio: LOCAL_RESPONSIVE_ASSET_CONTRACT.aspectRatio,
          grid: LOCAL_RESPONSIVE_ASSET_CONTRACT.grid,
          touchTarget: LOCAL_RESPONSIVE_ASSET_CONTRACT.touchTarget
        }),
        remote: false,
        src: null,
        file: null,
        networkRequired: false
      });
      items.push(entry);
      return entry;
    },
    list() {
      return Object.freeze([...items]);
    },
    get count() {
      return items.length;
    }
  });
}

export function siteStylesheet(content) {
  return Object.freeze({
    path: 'public/site.css',
    localPath: 'site.css',
    kind: 'stylesheet',
    contentType: 'text/css; charset=utf-8',
    content,
    sha256: sha256Hex(content),
    bytes: utf8ByteLength(content)
  });
}
