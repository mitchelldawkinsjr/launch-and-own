# WS5 — typed schema, registry and validator

Offline, zero-dependency pure-ESM implementation slice for milestone M2 (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work
thread [#331](https://github.com/mitchelldawkinsjr/launch-and-own/issues/331)).
It builds on the frozen M0 WS2/WS3 contracts and sits under the
`packages/site-spec/src/ws5-implement/` area so the wiring stream and WS6/WS7/
WS8 can consume it without a second publishing or provisioning path.

## What it implements

- **Typed schema** (`schema.mjs`): closed typed fields (`text`, `textArray`,
  `email`, `contactForm`, `boolean`, `enum`, `objectList` with nested closed
  fields), field builders, defaults, bounds, WS3 safe-text/email/attachment
  validation, unknown-field refusal and immutable deterministic results.
- **Typed registry** (`registry.mjs`): `defineModuleDescriptor`,
  `createModuleRegistry`, `extendModuleRegistry` and the immutable
  `DEFAULT_MODULE_REGISTRY` with all 14 WS2/WS3 module variants. Registrations
  refuse duplicate ids, malformed identities, unsupported versions, unknown
  presets, asset-dependent modules, invalid fields/defaults and
  prototype-shadowing names. Forged registry objects are rejected before any
  method is called. New reviewed modules (for example WS7/WS8 variants) are
  accepted only in a registry that explicitly registered them.
- **Validator** (`validator.mjs`): `validateSiteSpec` / `validateDesignSpec`
  validates v2 specs with structured errors carrying `page`, `moduleIndex`,
  `moduleId`, `field`, `path`, `code`, `message`, optional `hint`, and a
  deterministic `normalized` snapshot, per-module props, page summaries,
  route plan and optional instance plan.
- **Version compatibility** (`version.mjs`): v1 (missing version or explicit 1)
  dispatches unchanged as `legacy-passthrough`; explicit v2 is
  `typed-validated`; any other version is refused with
  `unsupported_site_spec_version`. Supports contract/schema/module/registry/
  validator version checks that reject unsupported versions and echo no
  secret-like inputs.
- **Unique instance IDs** (`instances.mjs`): `buildInstancePlan` derives every
  root/header/content/footer ID through WS2 `deriveInstanceId(scopeKey, slot,
  moduleId)`, never emits `scopeKey`, and refuses duplicate slots or instance
  IDs. `validateInstancePlan` rejects duplicate/substituted IDs, wrong
  derivations or selectors, missing/extra slots, module/route substitution,
  instance-list gaps, flat `instances` entries that differ from their own slot
  (`instance_slot_mismatch`) and scope-key leaks.
- **Routes and internal links** (`routes.mjs`): `buildRoutePlan`,
  `validateRoutePlan`/`validateRoutes`, `resolveRoute`, `validateInternalLink`
  and `validateLinkSet` enforce the static WS2 route allowlist per layout,
  canonical paths and aliases, `#main` and derived `#lo-<12 hex>` anchors that
  exist in the page's instance plan, and optional validated `mailto:` links.
  External/remote URLs, query/hash route suffixes, traversal/percent-encoding,
  reserved asset paths and secrets are refused.
- **Asset validation** (`assets.mjs`): `validateSpecAssets` refuses declared
  `spec.assets`; `validateAssetReference` refuses remote/uploaded references
  and disabled `/assets/...` paths; `validateAssetMetadata` wraps WS3 record
  validation; `validateAssets` always returns `admitted: []` with
  `assets_disabled` and never invokes a callback.
- **Runnable demo** (`demo.mjs`, Node-only adapter): validates the frozen
  fixtures and representative negative inputs and prints deterministic JSON
  evidence.

## Usage for downstream streams / wiring

```js
import {
  validateSiteSpec,
  formatValidationErrors,
  DEFAULT_MODULE_REGISTRY,
  extendModuleRegistry,
  defineModuleDescriptor,
  textField
} from './packages/site-spec/src/ws5-implement/index.mjs';

const result = validateSiteSpec(spec, {
  scopeKey: 'site:alder-rye',
  contactForm: { workerUrl: 'https://forms.alder-rye.workers.dev', sitekey: 'abcdefgh1234' },
  links: [{ page: 'index', href: '/', field: 'nav.home' }]
});
if (!result.ok) console.error(formatValidationErrors(result.errors));

// Register additional reviewed variants only in an explicit registry:
const custom = defineModuleDescriptor({
  id: 'faq.accordion',
  kind: 'content',
  fields: { heading: textField({ required: true, maxChars: 80 }) },
  presetSupport: ['fieldnote', 'signal']
});
const registry = extendModuleRegistry(DEFAULT_MODULE_REGISTRY, [custom]);
```

The slice is re-exported from `packages/site-spec/src/index.mjs` and mapped as `./ws5` by the
wiring stream ([docs/M2_ENGINE_WIRING.md](../../../../docs/M2_ENGINE_WIRING.md)); the package router
stays unchanged with no routed mount.

## Verification

From the repository root:

```sh
node --test packages/site-spec/test/ws5-implement/*.test.mjs
npm --prefix packages/site-spec test
node packages/site-spec/src/ws5-implement/demo.mjs
npm test
```

The tests cover valid fieldnote/signal fixtures, legacy/version dispatch,
descriptive page/module/field errors, typed schema parity with WS3
`validateModuleProps`, custom/duplicate/incompatible/unregistered module
refusals, forged-registry callback isolation, unique instance IDs and
tampering, route/link positives and negatives, disabled asset admission and
callback isolation, purity (no Node built-ins/fetch/dynamic import in core) and
the runnable demo.
