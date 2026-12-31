// WS23 live sibling-slice bridge (pure ESM module imports only).
//
// Named repository.mjs to match the frozen WS10/WS22 adapter naming convention.
// Reuses live M0/M2/M3/M4 modules by reference; nothing is copied, rewritten
// or mutated. No Node built-ins, DOM globals, dynamic imports or network calls.

import * as ws1Read from '../../../../src/ws1-read/index.mjs';
import * as ws2 from '../../../../src/ws2-define/index.mjs';
import * as ws3 from '../../../../src/ws3-define/index.mjs';
import * as ws4 from '../../design-system/index.mjs';
import * as ws5 from '../ws5-implement/index.mjs';
import * as ws6 from '../ws6-implement/index.mjs';
import * as ws7 from '../ws7-implement/index.mjs';
import * as ws8 from '../ws8-implement/index.mjs';
import * as ws9 from '../ws9-compose/index.mjs';
import * as ws10 from '../ws10-independent/index.mjs';
import * as ws11 from '../ws11-confirm/index.mjs';
import * as ws12 from '../ws12-shell/index.mjs';
import * as ws13 from '../ws13-service/index.mjs';
import * as ws14 from '../ws14-trust/index.mjs';
import * as ws15 from '../ws15-conversion/index.mjs';
import * as ws16 from '../ws16-people/index.mjs';
import * as ws17 from '../ws17-registry/index.mjs';
import * as ws18 from '../ws18-industry/index.mjs';
import * as ws19 from '../ws19-multi/index.mjs';
import * as ws20 from '../ws20-local/index.mjs';
import * as ws21 from '../ws21-run/index.mjs';
import * as ws22 from '../ws22-independent/index.mjs';

export {
  ws1Read,
  ws2,
  ws3,
  ws4,
  ws5,
  ws6,
  ws7,
  ws8,
  ws9,
  ws10,
  ws11,
  ws12,
  ws13,
  ws14,
  ws15,
  ws16,
  ws17,
  ws18,
  ws19,
  ws20,
  ws21,
  ws22
};

export const WS23_LIVE_CONTRACT_MODULES = Object.freeze({
  ws1Read,
  ws2,
  ws3,
  ws4,
  ws5,
  ws6,
  ws7,
  ws8,
  ws9,
  ws10,
  ws11,
  ws12,
  ws13,
  ws14,
  ws15,
  ws16,
  ws17,
  ws18,
  ws19,
  ws20,
  ws21,
  ws22
});
