// WS17 live slice source bridge (M3 hub #313, work thread #361).
//
// Centralizes the live imports of the WS7/WS8 foundation slices and the
// WS12-WS16 M3 slices so the rest of the pure WS17 reconciliation core imports
// only reviewed shared contracts and this local module. No code is copied: the
// namespaces below are the actual slice entry points, preserving descriptor
// object identity and renderer/style function references. Pure ESM: no Node
// built-ins, DOM globals, network or callbacks.

import * as ws7 from '../ws7-implement/index.mjs';
import * as ws8 from '../ws8-implement/index.mjs';
import * as ws11 from '../ws11-confirm/index.mjs';
import * as ws12 from '../ws12-shell/index.mjs';
import * as ws13 from '../ws13-service/index.mjs';
import * as ws14 from '../ws14-trust/index.mjs';
import * as ws15 from '../ws15-conversion/index.mjs';
import * as ws16 from '../ws16-people/index.mjs';

export {
  ws7,
  ws8,
  ws11,
  ws12,
  ws13,
  ws14,
  ws15,
  ws16
};
