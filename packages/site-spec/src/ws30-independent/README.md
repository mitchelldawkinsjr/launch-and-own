# WS30 adversarial review (#419)

Reviewed WS29 at `adc0c795b308eb6dcacaedd87c7766e186c354f5`. Use `git rev-parse HEAD` for the reviewed checkout and `git log -1 --format=%H -- packages/site-spec/src/ws30-independent packages/site-spec/test/ws30-independent` for the review revision.

Run `node --test packages/site-spec/test/ws30-independent/*.test.mjs` from the root on Node 22. The existing site-spec CI job discovers these tests through `node --test`. The root suite separately exercises onboarding and WS14. No route, configuration, migration or production entry point is required.

| Boundary | Evidence |
| --- | --- |
| Tenant, account, owner | review.test.mjs invokes WS14 probes for substituted approval and provider evidence. Each must refuse with the expected code and zero writes. |
| Stale or substituted evidence | review.js checks WS29 runner and negatives results for WS26 and WS27 approved exports through WS24 and WS23. Two positive controls each require one sink call. Refusals require zero. |
| Content and assets | The same review requires traversal, markup, credential and unauthorized extension refusals from WS27. |
| Unavailable integration | WS28 unconfigured and demo submissions must fail without provider, send or verification activity. |
| Confirmation and replay | WS14 duplicate authorization and apply probes count executions and writes. onboarding/worker.test.mjs, imported-edit-flow.test.mjs and site-update-flow.test.mjs cover OAuth consumption, form approval and PR reuse. |
| Source and runtime | WS25 manual brief through WS26 preview and WS27 repository export. Independently hash both ZIPs and static bytes, inspect all entries for fixture identity, compare source paths and rebuild in isolation. |

WS29 uses synthetic acceptance records. The offline export gate checks current evidence on each invocation. It has no single-use ledger. The replay checks cover onboarding mutations, not exactly-once delivery to arbitrary export sinks. Archive checks cover the sample and known identity markers. Hashes prove consistency, not signed origin. No live provider, customer acceptance or release decision is established.
