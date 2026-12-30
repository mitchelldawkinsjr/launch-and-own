# `packages/site-spec/test/`

Test layout for the site-spec package scaffold (M2, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

- Tests for a feature slice live in `test/<area>/` matching its `src/<area>/` directory.
- Run the package tests from `packages/site-spec/` with `npm test` (or
  `node --test`).
- [`scaffold/skeleton.test.mjs`](scaffold/skeleton.test.mjs) is the only test in the scaffold; it
  checks the manifest, config, entry point, router and start command without building features.
