# WS4 — Original design tokens and accessible reusable primitives

**Status: implemented offline design-system slice; owner-approved WS4 workstream.**
Recorded 2026-12-30 for the M1 website-architecture milestone (hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313), work thread
[#328](https://github.com/mitchelldawkinsjr/launch-and-own/issues/328)).

Builds on the frozen [WS2-DEFINE](WS2-DEFINE.md) token/preset/scoped-CSS contract and
[WS3-DEFINE](WS3-DEFINE.md) safety/HTML/class allowlist. Machine-readable source:
[`packages/site-spec/index.mjs`](../../packages/site-spec/index.mjs) (entry point) and
[`packages/site-spec/design-system/`](../../packages/site-spec/design-system/).
Verification: `node --test tests/ws4-design-system-check.mjs`.
Runnable demo: `node packages/site-spec/design-system/demo.mjs --out <dir>`.

This slice is a working pure-ESM implementation, not only a contract or fixture. It adds no
route, Worker import, Wrangler key, binding, D1 migration, provider call, credential,
release-matrix surface or second publishing path. Hosted onboarding behavior and availability are
unchanged; a green check is offline/mock evidence, not live-service acceptance.

---

## 1. Scope and files

Owned paths in this slice:

- `packages/site-spec/index.mjs` — package entry re-exporting the design-system slice.
- `packages/site-spec/design-system/tokens.mjs` — original token re-exports, appearance
  resolution, branding validation and contrast enforcement.
- `packages/site-spec/design-system/styles.mjs` — scoped stylesheet generator, focus/reduced
  motion/responsive contracts, instance-id resolution.
- `packages/site-spec/design-system/primitives.mjs` — accessible HTML primitives, shell/document
  composition and safe response helpers.
- `packages/site-spec/design-system/system.mjs` — `createDesignSystem` factory for bound
  preset/branding with per-call dark-mode/config overrides.
- `packages/site-spec/design-system/demo.mjs` — Node-only runnable demo adapter that writes
  validated preview pages and prints JSON evidence.
- `packages/site-spec/design-system/README.md` — usage and verification guide.
- `tests/ws4-design-system-check.mjs` — offline verification suite (picked up by the existing
  `tests/*-check.mjs` glob in `npm test`).
- `docs/contracts/WS4-DESIGN-SYSTEM.md` — this record.

The existing M0 wiring guard was adjusted only to permit the later M1
`packages/site-spec/` directory while still forbidding `packages/design-system`,
`packages/site-engine`, `src/design-renderer`, npm workspaces and runtime dependencies.

---

## 2. Original tokens and appearance presets

The closed 63-token WS2 semantic contract is the single token source; WS4 re-exports it as
`DESIGN_TOKENS`, `DESIGN_TOKEN_NAMES`, `APPEARANCE_PRESETS`, `PRESETS`, `resolveTokens`,
`evaluateContrast`, `cssVarFor` and `contrastRatio`. No legacy theme palette or remote font is
introduced.

Two original presets each expose light and dark color modes plus comfortable/compact density:

| Preset | Direction | Default mode | Default density | Signature |
| --- | --- | --- | --- | --- |
| `fieldnote` | Warm editorial journal | `light` | `comfortable` | serif system display, warm paper/clay palette, soft radii, centered header, editorial hero, stacked services |
| `signal` | Precision studio | `dark` | `compact` | geometric system sans, cool mineral/cobalt palette, compact radii/rhythm, bar header, split hero, grid services |

`resolveAppearance({ preset, colorMode, density, branding })` returns the resolved 63-token map,
the `--lo-*` CSS var map, branding name default and a WCAG 2.2 AA contrast report. Validation
rejects unknown presets/modes/densities/fields with structured `DesignSystemError` codes.

### Configurable branding and dark mode

`branding` accepts only `name`, `accent`, `accentForeground` and `focusRing`:

- `name` is safe plain text (≤80 chars) and becomes the display brand name; defaults are
  fictional preset names (`Alder & Rye`, `Northline Works`).
- `accent` overrides `text.accent` and `action.background`; `accentForeground` overrides
  `action.foreground` (when omitted, black/white is chosen by maximum contrast); `focusRing`
  overrides `focus.ring`.
- Overrides stay inside the same 63 token names and `--lo-*` vars; `validateAppearance` returns
  `branding_contrast_failed` if any of the 12 WCAG pairs fails (text/action ≥4.5:1, border/focus
  ≥3:1). No arbitrary CSS/color strings are accepted outside `#rrggbb`.

`colorMode: 'light' | 'dark'` is configurable per appearance call, and `createDesignSystem({
preset, branding })` binds defaults so callers can switch mode, branding or density per
`appearance`, `scopedCss` or `preview` call.

---

## 3. Scoped styles, focus, reduced motion and responsive evidence

`generateScopedCss({ appearance | preset/colorMode/density/branding, scopeKey | instanceId })`
derives the deterministic WS2 root id `lo-<12 hex>` from `scopeKey` (or accepts the exact
`instanceId`), emits all 63 token declarations and component rules under
`[data-lo-scope="<id>"]`, and validates the result with WS2 `validateScopedCss` and the exact
resolved `allowedVars` before returning. Scope keys never appear in CSS; module declarations
consume `var(--lo-*)` only; no raw hex outside token declarations, no `@import`/`@font-face`/
`url()`/`!important`/scripts/backslashes/`</style>`.

- **Focus contract** (`FOCUS_CONTRACT`): `:focus-visible` outline `3px solid var(--lo-focus-ring)`
  with `3px` offset on actions, brand, skip link and nav links; skip link targets `#main`.
  Footer and CTA band links use `var(--lo-text-inverse)` for the same outline geometry.
  The independent contrast test checks these links against `surface.inverse` in both
  presets and modes, including custom focus colors.
- **Reduced motion** (`REDUCED_MOTION_CONTRACT`): `@media (prefers-reduced-motion: reduce)` forces
  `transition-duration: var(--lo-motion-reduced-duration)` (`0ms`),
  `transition-timing-function: var(--lo-motion-reduced-ease)` (`linear`) and `transform: none` on
  active/focused controls. No animation, autoplay, infinite or keyframe rules are generated;
  token durations are capped at 420ms.
- **Responsive** (`RESPONSIVE_CONTRACT`, `BREAKPOINTS`): mobile-first single-column base, two
  columns at `720px`, three columns at `1024px`, narrow adjustments at `640px` (full-width
  actions, reduced section padding, 4:3 media), fluid `clamp()` display/heading tokens, token
  gutters/prose measure, wrapping, and ≥44px touch targets (`density.touchTarget`) in both
  densities. Media primitives render a labelled responsive frame (`16 / 9` desktop, `4 / 3`
  narrow) with no remote assets.

---

## 4. Accessible reusable primitives

All primitives emit only the closed WS3 HTML tag/attribute/role/class allowlist; text is
validated (no markup/schemes/URLs-in-copy/control chars/secrets) and escaped; URLs are validated
by kind (`route`, `mailto`, `fragment`); classes are validated by `validateClassTokens`; no
inline styles, scripts or remote assets are emitted. Full documents pass WS3
`validateRenderedHtml`.

| Family | Exports |
| --- | --- |
| layout | `renderSection`, `renderContainer`, `renderStack`, `renderGrid`, `renderColumns` |
| surface | `renderPanel`, `renderSurface` |
| typography | `renderEyebrow`, `renderHeading` (levels 1–3), `renderCopy`, `renderProse`, `renderBrand` |
| button | `renderButton` / `renderAction` (validated link via `href`, or `type="submit"` button), `renderActions` |
| media | `renderMedia` (required safe `alt` as labelled `role="region"`, optional caption/label, CSS-only frame) |
| cards | `renderCard`, `renderCardGrid`, `renderList` |
| focus | `renderSkipLink` (`#main`), focus CSS contract |
| reduced motion | generated CSS reduced-motion media query, exported contract |

Shell helpers `renderHeader`, `renderFooter`, `renderDocument` and the high-level
`renderPreview` compose complete documents with the existing CSP shape, one `<h1>`, landmarks,
skip link, system fonts and the deterministic scoped style block. `renderPreview` renders
Fieldnote and Signal appropriately (centered/editorial/stacked vs bar/split/grid) and respects
branding/dark mode.

---

## 5. Verification and runnable demo

```sh
node --test tests/ws4-design-system-check.mjs
node packages/site-spec/design-system/demo.mjs --out /tmp/ws4-design-preview
node --test tests/m0-define-wiring-check.mjs
npm test
```

The check verifies package purity (no Node built-ins/dynamic import/fetch in core modules),
two distinct presets and all 8 preset × mode × density resolutions, independent WCAG AA contrast
math (plus accessible and rejected branding overrides), scoped-CSS validation for every
combination and tampering refusal, focus/reduced-motion/responsive rules, primitive escaping/
URL/class/accessibility refusals, full preview/document validation through WS3/WS2, deterministic
output, factory configurable branding/dark mode, and the runnable demo writing five validated
preview pages. `npm test` picks up the check through its existing `tests/*-check.mjs` glob with
no root `package.json` or workflow script change.
