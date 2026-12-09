// Aggregator so `npm test` (which globs `assistant/*.test.mjs`) runs the WS11
// suite without editing package.json. Same pattern as
// `onboarding/ws10-catalog.test.mjs`.
import '../tests/ws11-first/provider-evidence.test.mjs';
import '../tests/ws11-first/scope.test.mjs';
import '../tests/ws11-first/select-scope.test.mjs';
import '../tests/ws11-first/catalogue-revision.test.mjs';
import '../tests/ws11-first/plan.test.mjs';
import '../tests/ws11-first/worker.test.mjs';
import '../tests/ws11-first/widget.test.mjs';
import '../tests/ws11-first/adapter.test.mjs';
import '../tests/ws11-first/lifecycle.test.mjs';
