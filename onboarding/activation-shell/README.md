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
  `needs_consent`, `needs_plan`, `needs_site`, `needs_launch`, `needs_domain`,
  `stale` or `external_setup` from a recorded checkpoint, a fresh fenced snapshot, or the
  WS3 scope catalogue — never from a guess. A stale snapshot says so; it is
  not turned into a consent request.
- **Fences by site.** Every job screen and action first proves the checkpoint's
  fence digest is the current signed-in principal plus the discovered site —
  not merely the same site id. A job from another owner or account, like a
  guessed job id, is answered as if it did not exist.
- **Reuses the existing verified launch.** A site whose launch is already
  verified by the onboarding flow is live for dependency purposes and keeps
  its verified site action, even when no WS4 checkpoint exists for it.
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
  launchEvidence,                     // existing verified launch for this site
  siteDomains,                        // hostnames already verified on this site
  collectConsentInputs,               // trusted WS3 cost evidence
  grantPath, paths, csrfOf, jobContext, ids
})
```

`snapshot({ fence, site })` must be a fresh WS2 capability snapshot for that
exact fence or `null`. The shell applies the same fence, maximum-age and expiry
rules as WS2 preflight, so evidence the preflight would reject is shown as a
recheck rather than as Ready. `jobContext` is the server-side presentation
drawer for the exact reviewed envelopes; the hosted wiring must back it with
the same sealed storage the other flows use, never with the browser. The
default is in-process memory, which is enough for tests and for a single worker
process.

`launchEvidence({ fence, site })` returns the existing onboarding evidence for
a site the owner already launched — an `onboarding_launch_jobs` live row or the
toolkit's current publication summary — or `null`. The shell accepts it only
when the owner and Cloudflare account match the fence, at least one recorded
site, repository, or Pages project ID matches discovery, and all comparable
identities agree. A launch row supplies the expected commit SHA. A toolkit
summary supplies the SHA from its last verified publication. Each production
SHA supplied by the launch record or current discovery must match that pin.

Pass the same `launchEvidence` reader to the shell and the shared engine
composition. Use the returned collector for both WS4 and WS5:

```js
const collectEvidence = withVerifiedLaunchDependency({
  collectEvidence: collectProviderEvidence,
  findSite,   // ({ fence }) => the current server-discovered site or null
  launchEvidence,
  now
})
```

The collector reads the launch again at dispatch and supplies the verified
`zip_launch` dependency to the existing WS3 fence.

`siteDomains({ fence, site })` returns the hostnames already verified on that
exact site (strings, or `{ hostname, verified: true }`). Email forwarding uses
one automatically when only one exists, or lets the owner select among them
when there are several. The chosen address stays with the activation through
provider consent. The card directs owners to custom domain setup when the site
has no verified address. The destination inbox is the only typed value.

Every approval form names the exact review it was rendered from. A submission
from a tab whose review was replaced is answered with the current review (or an
honest refusal) and never authorizes the replacement.

## Evidence

```bash
node --test onboarding/activation-shell.test.mjs
node tests/ws6-browser/demo-run.mjs
npx playwright test tests/ws6-browser/accessibility.spec.mjs
```

The Node suite covers the normal journey, missing-provider consent, empty and
stale discovery, too-old evidence, an existing verified launch, a foreign-fence
checkpoint, a lost review context, a superseded review, a fully owner-decided
input, verified-domain reuse for email forwarding, a missing plan capability,
duplicate/CSRF/foreign/crafted posts, re-key recovery, interrupted-response
reconciliation, rollback with the data export gate, persisted verification
times, and the audit's own negative cases. The Playwright spec renders the same
screens in the real onboarding shell and checks axe, 390 px overflow, 44 px
touch targets (including disclosures), keyboard access and progress/status
semantics across the journey and its recovery screens.

All providers are mocks. This work does not change live availability or the
release matrix; owner-only evidence is not independent customer acceptance.
