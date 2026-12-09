# WS6 — browser activation shell

The request surface an owner uses in the browser to add a service to a site
they already launched. It is route-less and provider-less: the wiring stream
binds the exported functions to its router and injects the signed-in session,
site discovery, capability snapshot, WS5 lifecycle manager and WS4 store.

```
board    service cards per discovered site
add      one Add click → begin + preflight → review OR missing-provider-consent
recheck  after the owner allowed it at the provider → one fresh activation
approve  the owner's single decision, bound to the exact review
apply    run under the WS5 guarantees, then verify
verify   re-read the provider and show the verified open/manage actions
recover  cancel, reconcile, re-authorize, rollback, data export
```
## What it may and may not do

- **Reuses discovery.** `session()` and `sites()` are the existing onboarding
  records. The shell never asks again for a GitHub login, account id,
  repository, project or provider token, and it renders no password field.
- **Never forks publishing.** The foundation (`zip_launch`) is added by the
  existing launch flow. The assistant keeps its own hosted wizard. An Add for
  either is refused; the card links to the existing surface.
- **Uses the shared engine.** Every write goes through the injected WS5
  lifecycle manager over the WS4 engine. The shell has no adapter, credential
  or network call, and it cannot grant itself provider permission.
- **Shows only proven state.** A card is `live`, `in_flight`, `ready`,
  `needs_consent`, `needs_plan`, `needs_site`, `needs_launch`, `stale` or
  `external_setup` from a recorded checkpoint, a fresh fenced snapshot, or the
  WS3 scope catalogue — never from a guess. A stale snapshot says so; it is
  not turned into a consent request.
- **Fences by site.** Every job screen and action first proves the checkpoint's
  site is in the signed-in discovery. A guessed job id from another tenant is
  answered as if it did not exist.
- **An empty discovery is not a failure.** A signed-in owner with no discovered
  website is told so and pointed at the existing launch flow; a genuine failed
  read is the only state that offers a retry.
- **No dead ends.** A stale snapshot offers the same re-read the Add would run
  before writing. If the server no longer holds a job's reviewed envelopes
  (restart, lost sealed storage), the screen says that plainly: before any
  write it offers to close the job and start again, and after a write it says
  what it cannot do — never a button that would fail and never a false claim
  that the screen "continues".
- **Zero terminal/credential copy.** `audit.mjs` inspects every rendered screen
  for command text, credential shapes, password fields, long opaque ids and
  re-entry fields, plus label/heading/id structure. The Node suite runs it over
  every screen in the journey.

## Wiring contract

```js
createActivationShell({
  view, fail, escape,                 // the worker's existing presentation
  manager, store, now,                // WS5 manager, WS4 store, epoch seconds
  session, sites, snapshot,           // existing sign-in + discovery + WS5 read
  serviceInputs,                      // trusted per-service defaults from the fence
  collectConsentInputs,               // trusted WS3 cost evidence
  grantPath, paths, csrfOf, jobContext, ids
})
```

`snapshot({ fence, site })` must be a fresh WS2 capability snapshot for that
exact fence or `null`. `jobContext` is the server-side presentation drawer for
the exact reviewed envelopes; the hosted wiring must back it with the same
sealed storage the other flows use, never with the browser. The default is
in-process memory, which is enough for tests and for a single worker process.

## Evidence

```bash
node --test onboarding/activation-shell.test.mjs
node tests/ws6-browser/demo-run.mjs
npx playwright test tests/ws6-browser/accessibility.spec.mjs
```

The Node suite covers the normal journey, missing-provider consent, empty and
stale discovery, a lost review context, a fully owner-decided input, stale
evidence, a missing plan capability, duplicate/CSRF/foreign/crafted posts,
re-key recovery, interrupted-response reconciliation, rollback with the data
export gate, and the audit's own negative cases. The Playwright spec renders
the same screens in the real onboarding shell and checks axe, 390 px overflow,
44 px touch targets (including disclosures), keyboard access and
progress/status semantics across the journey and its recovery screens.

All providers are mocks. This work does not change live availability or the
release matrix; owner-only evidence is not independent customer acceptance.
