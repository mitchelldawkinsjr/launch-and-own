// WS22 live sibling-slice bridge (pure ESM data/module imports only).
//
// Named repository.mjs to match the frozen WS10-independent adapter allowlist.
// Reuses live WS2/WS3/WS4/WS5/WS6/WS10/WS17-WS21 modules and bundled fixtures by
// reference; nothing is copied, rewritten or mutated. No Node built-ins, DOM
// globals or network calls.

import * as ws2 from '../../../../src/ws2-define/index.mjs';
import * as ws3 from '../../../../src/ws3-define/index.mjs';
import * as ws4 from '../../design-system/index.mjs';
import * as ws5 from '../ws5-implement/index.mjs';
import * as ws6 from '../ws6-implement/index.mjs';
import * as ws10 from '../ws10-independent/index.mjs';
import * as ws17 from '../ws17-registry/index.mjs';
import * as ws18 from '../ws18-industry/index.mjs';
import * as ws19 from '../ws19-multi/index.mjs';
import * as ws20 from '../ws20-local/index.mjs';
import * as ws21 from '../ws21-run/index.mjs';

import ws17Fixtures from '../ws17-registry/fixtures/module-fixtures.ws17.json' with { type: 'json' };
import industryNonprofit from '../ws18-industry/fixtures/industry-nonprofit.json' with { type: 'json' };
import industryHomeServices from '../ws18-industry/fixtures/industry-home-services.json' with { type: 'json' };
import industryWellnessCreator from '../ws18-industry/fixtures/industry-wellness-creator.json' with { type: 'json' };
import industryProfessionalServices from '../ws18-industry/fixtures/industry-professional-services.json' with { type: 'json' };
import multiPageFieldnote from '../ws19-multi/fixtures/multi-page-fieldnote.json' with { type: 'json' };
import singlePageSignal from '../ws19-multi/fixtures/single-page-signal.json' with { type: 'json' };

export { ws2, ws3, ws4, ws5, ws6, ws10, ws17, ws18, ws19, ws20, ws21 };

export const WS22_FIXTURES = Object.freeze({
  ws17Fixtures,
  industry: Object.freeze({
    nonprofit: industryNonprofit,
    'home-services': industryHomeServices,
    'wellness-creator': industryWellnessCreator,
    'professional-services': industryProfessionalServices
  }),
  site: Object.freeze({
    'multi-page-fieldnote': multiPageFieldnote,
    'single-page-signal': singlePageSignal
  })
});

export const WS22_FIXTURE_PATHS = Object.freeze({
  ws17Fixtures: 'packages/site-spec/src/ws17-registry/fixtures/module-fixtures.ws17.json',
  industry: Object.freeze({
    nonprofit: 'packages/site-spec/src/ws18-industry/fixtures/industry-nonprofit.json',
    'home-services': 'packages/site-spec/src/ws18-industry/fixtures/industry-home-services.json',
    'wellness-creator': 'packages/site-spec/src/ws18-industry/fixtures/industry-wellness-creator.json',
    'professional-services': 'packages/site-spec/src/ws18-industry/fixtures/industry-professional-services.json'
  }),
  site: Object.freeze({
    'multi-page-fieldnote': 'packages/site-spec/src/ws19-multi/fixtures/multi-page-fieldnote.json',
    'single-page-signal': 'packages/site-spec/src/ws19-multi/fixtures/single-page-signal.json'
  })
});
