# `packages/site-spec/src/`

Source layout for the site-spec package scaffold (M2, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

- Feature slices are added as `src/<area>/` (for example `src/<area>/index.mjs` plus its
  sibling modules).
- Each implemented slice registers or re-exports its public surface from
  [`index.mjs`](index.mjs) and, when it needs a routed mount, from [`router.mjs`](router.mjs).
- The scaffold currently adds no feature areas. Package config lives in
  [`../config.mjs`](../config.mjs).

Keep core modules zero-dependency pure ESM: no `node:*` imports, dynamic imports, DOM globals or
network calls. Thin Node adapters stay outside this directory.
