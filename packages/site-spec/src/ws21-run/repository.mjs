// WS21 live sibling-slice bridge (pure ESM data/module imports only).
//
// Named repository.mjs to match the frozen WS10-independent adapter allowlist.
// Reuses live WS17/WS18/WS19/WS20 modules and bundled fixture JSON by
// reference; nothing is copied, rewritten or mutated.

import * as ws2 from '../../../../src/ws2-define/index.mjs';
import * as ws17 from '../ws17-registry/index.mjs';
import * as ws18 from '../ws18-industry/index.mjs';
import * as ws19 from '../ws19-multi/index.mjs';
import * as ws20 from '../ws20-local/index.mjs';

import ws17Fixtures from '../ws17-registry/fixtures/module-fixtures.ws17.json' with { type: 'json' };
import industryNonprofit from '../ws18-industry/fixtures/industry-nonprofit.json' with { type: 'json' };
import industryHomeServices from '../ws18-industry/fixtures/industry-home-services.json' with { type: 'json' };
import industryWellnessCreator from '../ws18-industry/fixtures/industry-wellness-creator.json' with { type: 'json' };
import industryProfessionalServices from '../ws18-industry/fixtures/industry-professional-services.json' with { type: 'json' };
import multiPageFieldnote from '../ws19-multi/fixtures/multi-page-fieldnote.json' with { type: 'json' };
import singlePageSignal from '../ws19-multi/fixtures/single-page-signal.json' with { type: 'json' };

export { ws2, ws17, ws18, ws19, ws20 };

export const WS21_FIXTURES = Object.freeze({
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
