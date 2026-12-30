# WS4 — Original design tokens and accessible primitives

Hub [#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313) · work thread
[#328](https://github.com/mitchelldawkinsjr/launch-and-own/issues/328) · builds on the frozen
[WS2-DEFINE](../../../docs/contracts/WS2-DEFINE.md) and
[WS3-DEFINE](../../../docs/contracts/WS3-DEFINE.md) contracts.

Zero-dependency pure ESM design-system slice under the `packages/site-spec/` boundary. It turns
the M0 token/preset/safety contracts into runnable tokens, appearances, scoped CSS and accessible
HTML primitives. It adds no route, Worker import, Wrangler key, D1 migration, provider call,
release-matrix surface or second publishing path.

## What it implements

- **Original tokens**: the closed 63-token WS2 semantic contract, re-exported as
  `DESIGN_TOKENS`, `DESIGN_TOKEN_NAMES`, `PRESETS`, `resolveTokens`, `evaluateContrast` and
  `cssVarFor`. Colors, spacing, type, motion, radius and density all resolve to `--lo-*` vars.
- **Two contrasting presets**: `fieldnote` (warm editorial, light/comfortable default) and
  `signal` (cool precision studio, dark/compact default), each with explicit light and dark color
  modes and comfortable/compact density.
- **Configurable branding and dark mode**: `resolveAppearance({ preset, colorMode, density,
  branding })` and `createDesignSystem({ preset, branding })`. Branding can set `name` and
  color-override tokens (`accent`, `accentForeground`, `focusRing`); overrides stay in the closed
  token vocabulary and are refused (`branding_contrast_failed`) if any WCAG 2.2 AA pair fails.
- **Scoped styles**: `generateScopedCss({ appearance | preset/colorMode/density/branding,
  scopeKey | instanceId })` emits tokens and component rules scoped under the deterministic WS2
  selector `[data-lo-scope="lo-<12 hex>"]`. Output is validated by WS2 `validateScopedCss` before
  returning; scope keys never appear in CSS.
- **Accessible reusable primitives**: layout (`renderSection`, `renderContainer`,
  `renderStack`, `renderGrid`, `renderColumns`), surface (`renderPanel`/`renderSurface`),
  typography (`renderEyebrow`, `renderHeading`, `renderCopy`, `renderProse`, `renderBrand`),
  button/action (`renderButton`/`renderAction`, `renderActions`), media (`renderMedia`),
  cards (`renderCard`, `renderCardGrid`, `renderList`), focus (`renderSkipLink`) and reduced
  motion (in generated CSS). All output uses only the WS3 closed HTML/class/role/attribute
  allowlist, validates/escapes text and URLs, and emits no scripts or remote assets.
- **Focus and reduced motion**: `:focus-visible` uses `focus.ring` on standard surfaces and
  `text.inverse` on footer and CTA band links for at least 4.5:1 contrast. The generated CSS has
  `@media (prefers-reduced-motion: reduce)` forcing `motion.reducedDuration` (`0ms`) and
  `motion.reducedEase` (`linear`), removing transforms and defining no infinite/autoplay motion.
- **Responsive styles**: mobile-first single-column base, 2 columns at `720px`, 3 columns at
  `1024px`, narrow adjustments at `640px`, fluid `clamp()` type tokens, responsive media frames
  (16:9 desktop, 4:3 narrow), token gutters/measures, wrapping and ≥44px touch targets.
- **Full document renderer**: `renderPreview(...)` and `renderDocument(...)` produce complete
  deterministic pages that pass WS3 `validateRenderedHtml` and WS2 `validateScopedCss`, with the
  existing CSP shape and no remote assets.

## Usage

```js
import {
  createDesignSystem,
  generateScopedCss,
  renderPreview,
  resolveAppearance
} from './packages/site-spec/index.mjs';

const appearance = resolveAppearance({
  preset: 'fieldnote',
  colorMode: 'dark',
  branding: { name: 'Harbor & Pine', accent: '#235c4a', accentForeground: '#ffffff' }
});

const css = generateScopedCss({ appearance, scopeKey: 'site:harbor-pine' });
const html = renderPreview({
  preset: 'fieldnote',
  colorMode: 'dark',
  scopeKey: 'site:harbor-pine'
});

const system = createDesignSystem({ preset: 'signal', branding: { name: 'Studio North' } });
const lightHtml = system.preview({ colorMode: 'light', scopeKey: 'site:studio-north' });
```

## Verification and runnable demo

```sh
node --test tests/ws4-design-system-check.mjs
node packages/site-spec/design-system/demo.mjs --out /tmp/ws4-design-preview
```

The check runs under the repository's existing `npm test` glob
(`tests/*-check.mjs`) and covers all 8 preset × mode × density combinations, independent WCAG AA
contrast calculations, branding accept/refuse cases, scoped-CSS validation and tampering refusal,
responsive breakpoint/focus/reduced-motion rules, primitive escaping/URL/class safety, full
rendered-document validation, deterministic output and the runnable demo. The demo writes five
validated preview HTML files (Fieldnote/Signal light/dark plus a branded Fieldnote page) and
prints JSON evidence.
