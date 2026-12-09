# WS13 — friction parity QA

Hub [#237](https://github.com/mitchelldawkinsjr/launch-and-own/issues/237) · M4
(independent acceptance and release). Depends on M2 (migrated-service adapters) and
M3 (catalogue and first new service).

WS13 measures the **existing ZIP launch** against **service activation for an
equivalent already-connected account**, with one method and one report. It
targets:

- no extra non-provider manual actions beyond justified consent or configuration;
- zero shell/manual secrets or copied provider identifiers;
- no duplicate data entry;
- under five minutes for supported uncomplicated activation — **measured, not
  promised**;
- unavoidable provider steps recorded separately.

It adds **no** route, **no** Worker binding, **no** D1 migration, **no** provider
call and **no** second publishing or provisioning path. `onboarding/worker.mjs`
does not import it. The wiring stream injects the recorded journeys.

## What is measured

| Journey | How it is measured |
| --- | --- |
| Existing ZIP launch | The real onboarding Worker is re-run through `tests/fixtures/ws1-baseline/zip-trace.mjs` with simulated GitHub/Cloudflare providers. The measured counts are checked against the WS1 inventory's recorded ceiling, so a drift in either fails loudly. The **comparison** baseline removes the connect, consent, install and account-selection steps from the same WS1 journey, because a service activation starts after the ordinary sign-in grant. The first-time journey is shown as context only; it is a looser ceiling, not a stricter one. |
| Service activation | The real WS6 activation shell drives the real WS4/WS5 engine and the WS10 fixture adapter: board → Add → (missing provider consent → re-check) → review → approve → run → verified live. The owner actions are read from the **rendered Add form**, not from the module that was supposed to render it. Inputs, selects, textareas and every acknowledgement box are read; an undeclared control is refused. |

Both journeys use the same WS1 counting method:

| Unit | Definition |
| --- | --- |
| Click | One primary link or button activation. Details toggles, checkbox toggles and anchors are not clicks. |
| Provider approval | One distinct provider consent or install screen. |
| Manual input | One typed value, selection or acknowledgement. Grouped fields on one screen count once. |
| Provider step | An owner action in a provider surface (consent, installation, dashboard). Listed separately; never counted as a platform click. |
| Effort | required clicks + provider approvals + manual inputs. |
| Timing | Elapsed monotonic time from the first owner action to verified live. Provider page time is subtracted and reported separately. |

## The six criteria

| Criterion | Passes when |
| --- | --- |
| `manual_actions_justified` | Every required manual input is consent or configuration, there are no unjustified inputs, and there are no more than the already-connected ZIP baseline's two. |
| `no_manual_secrets_or_ids` | Zero secret inputs, zero copied identifiers, and the WS6 screen audit finds no command, credential or re-entry shape on any rendered screen. |
| `no_duplicate_data_entry` | No fact is entered twice and no Add form asks again for a fact the session or discovery already knows. |
| `effort_within_zip_baseline` | Owner effort is at or below the already-connected ZIP launch (2 clicks, 0 provider approvals, 2 manual inputs, effort 4), or the excess is entirely justified consent/configuration with no extra click. Extra clicks are reported as failures. |
| `provider_steps_recorded` | Every expected provider step is recorded with provider, category and reason; none is marked avoidable. |
| `five_minute_target` | Owner-active time is at or under 300000 ms **in a validated owner trace that ends at an explicit verified-live marker**. A rehearsal reports `not_measured`. |

## Modules

| Module | Guarantee |
| --- | --- |
| `method.mjs` | The vocabulary: event kinds, manual-input classes, provider-step categories, measurement sources, criteria, the five-minute target and the WS2 manual requirements that are provider-dashboard steps. |
| `recorder.mjs` | The only way an event enters a measurement. Validates shape, enforces non-decreasing monotonic time, refuses duplicate ids, and refuses any typed value, credential, raw identifier or email **at record time**, so a report or trace cannot leak what the owner typed. |
| `measure.mjs` | Arithmetic over validated events: counts, justified/unjustified manual actions, secrets, identifiers, repeated facts, known-fact re-entry, provider steps, completeness, and the timing block with its honest measurement status. |
| `parity.mjs` | Reads the baseline from `src/ws1-baseline/inventory.mjs`, derives the already-connected journey from the same steps, reports the first-time journey as context, compares a measured journey criterion by criterion, and refuses a failed parity. `assertBaselineConsistency` proves the re-run ZIP trace still matches both WS1 journeys. |
| `live-trace.mjs` | The only accepted owner trace shape. Validates source, recorder, ISO time, strictly advancing timestamps, one explicit last `verified_live` marker and real elapsed time, then measures it. Provider page time is subtracted only when each duration fits before the next event and the total is below elapsed time. |
| `report.mjs` | One redacted Markdown/JSON report: baseline, service table, blocked services, per-criterion detail, provider steps and the disclosure of what a rehearsal cannot prove. |
| `cli.mjs` | `--template` prints an empty trace; `--trace <file>` measures a real one and prints the report. |
| `index.mjs` | Wiring entry point. |

## Wiring

```js
import {
  createFrictionRecorder,
  summarizeFriction,
  compareParity,
  zipBaseline,
  buildFrictionReport,
  formatFrictionReport
} from './onboarding/ws13-friction/index.mjs';

const recorder = createFrictionRecorder();       // monotonic clock
recorder.manualInput({
  id: 'domain.input.hostname', label: 'The website address you own',
  inputClass: 'configuration', fact: 'pages_domain.hostname'
});
recorder.click({ id: 'domain.add', label: 'Add custom domain' });
// …record exactly the owner actions the journey renders…

const summary = summarizeFriction(recorder.events(), {
  service: 'domain',
  label: 'Custom domain attachment',
  source: 'rehearsal',                            // or owner_live from a trace
  expectedProviderSteps: { steps: ['dns-tls-completion'], approvals: [] },
  screenAudit: { screens, violations }
});
const parity = compareParity({ baseline: zipBaseline(), candidate: summary });
const report = buildFrictionReport({
  zip: { baseline: zipBaseline(), measurement: null },
  services: [{ service: 'domain', label: 'Custom domain attachment', summary, parity }],
  generatedAt: new Date().toISOString()
});
console.log(formatFrictionReport(report));
```

The report is also accepted as JSON (`reportToJson`) for a release artifact.

## Verification

```sh
node --test tests/ws13-friction/*.test.mjs
node tests/ws13-friction/run.mjs
node tests/ws13-friction/run.mjs --json
node onboarding/ws13-friction/cli.mjs --template
node onboarding/ws13-friction/cli.mjs --trace owner-trace.json
```

`tests/ws13-friction/` uses the WS6 shell harness and the real ZIP trace:

| Suite | Covers |
| --- | --- |
| `measure.test.mjs` | recorder validation and redaction, monotonic time, classification, duplicate facts, provider steps, rehearsal versus measured timing, empty journeys |
| `parity.test.mjs` | WS1 baseline counts, a clean pass, a pending rehearsal, and a failing case for every criterion, plus baseline drift |
| `live-trace.test.mjs` | trace validation and redaction, provider-time subtraction, over/under target, CLI end to end, template refusal |
| `journeys.test.mjs` | the real ZIP re-measurement, every measured service, forms' one consent, email's single inbox input, domain's DNS/TLS provider step, blocked-service reporting, report honesty, and the honest extra-click failures for forms/domain/email |
| `controls.test.mjs` | rendered-control reading: textareas, selects, inputs and every acknowledgement box; undeclared controls are refused; known facts are re-entry, secrets are secret and copied ids are identifiers |

`run.mjs` prints the whole report and exits non-zero on a measured parity failure.
`--strict` also exits non-zero when a supported service is blocked. Until the
findings below are fixed, that means exit 1 today: forms, custom domain and
email forwarding fail the effort criterion, and `--strict` adds the blocked
update-previews service. The exit code returns to zero only when a fixed
activation path re-measures at or under the already-connected baseline.

The wiring stream adds `tests/ws13-friction/*.test.mjs` to the repository test
set; WS13 does not edit `package.json`. Until that wiring lands, the repository
wiring check reports the missing glob (and only that check).

## Findings

- **Forms, custom domain and email forwarding exceed the already-connected ZIP launch by one
  explicit run click** (forms also has the provider-consent re-check click). The connected ZIP
  journey is 2 clicks + 2 manual inputs + 0 provider approvals (effort 4); these services are
  effort 6, 5 and 5. WS13 reports them as `fail` on `effort_within_zip_baseline` and lists the
  extra click with no consent/configuration basis instead of hiding it behind the looser
  first-time ceiling. The fix belongs to the activation shell/lifecycle: the ZIP launch
  auto-advances after approval, while a service activation renders a separate "Start the run".
- **Update previews is blocked.** Its reviewed operation id
  `cloudflare.pages.preview_policy.verify` contains an underscore, while the WS4
  checkpoint validator (`onboarding/ws4-orchestration/checkpoints.mjs`) and the
  WS2 receipt validator (`src/ws2-provisioning/receipts.mjs`) accept only
  `[a-z0-9.]`. The activation stops at approve with `invalid_checkpoint`
  ("Checkpoint step operationId is invalid"). WS13 reports it as blocked and
  claims no friction parity for it. The fix belongs to the WS2/WS4 owners; it is
  not a WS13 change.
- **Forms needs one incremental consent after a ZIP launch** (`d1.write`,
  `workers-scripts.admin`). It is recorded as one provider consent plus the
  "I allowed it — check again" click.
- **Domain and email forwarding keep DNS/TLS and routing enablement with the
  owner.** They are recorded as provider dashboard steps, separate from the one
  hostname or inbox value the owner supplies.
- **No measured service asks for a shell command, secret, copied id or known
  fact again.** Every rendered screen passes the WS6 honesty audit.

## Truthfulness

- Action counts are measured from the journeys the owner runs; they are not
  estimates.
- The comparison ceiling is the already-connected WS1 ZIP journey. The
  first-time journey is context only and is a looser ceiling; WS13 does not
  call it stricter.
- A rehearsal measures **platform time**. It cannot measure owner think time or
  provider page time, so the five-minute target stays `not_measured` until an
  owner live trace is supplied. The report never upgrades a rehearsal. A live
  trace without the explicit verified-live end marker is refused.
- `tests/ws13-friction/run.mjs` against mocked providers is contract evidence,
  not owner live evidence and not independent customer acceptance. WS15 runs the
  consented pilots.
- Live availability is unchanged. The release matrix still governs every
  service, and this directory adds no route, Wrangler key or migration.
- Traces carry stable labels, timestamps and fact names only. A typed value,
  credential, email address or provider id is refused at record time.

## Exit checklist for this workstream

- [x] The existing ZIP launch is re-measured and still matches the WS1 counts.
- [x] Supported service activations are measured through the real shell.
- [x] Justified consent/configuration is separated from unjustified manual actions.
- [x] Zero secrets, copied identifiers and duplicate data entry is enforced and tested.
- [x] Unavoidable provider steps are recorded separately and checked for completeness.
- [x] Extra owner effort is compared with the already-connected ZIP journey and reported with its basis or as a failure.
- [x] Platform time is measured; the five-minute target is never promised from a rehearsal.
- [x] A redacted owner-trace path requires an explicit verified-live end marker and measures the target for WS15's pilots.
- [ ] Owner live five-minute measurement and independent customer acceptance (WS15).
