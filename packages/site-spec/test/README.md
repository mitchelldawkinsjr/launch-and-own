# `packages/site-spec/test/`

Test layout for the site-spec package (M2, hub
[#313](https://github.com/mitchelldawkinsjr/launch-and-own/issues/313)).

- Tests for a feature slice live in `test/<area>/` matching its `src/<area>/` directory:
  `ws5-implement/`, `ws6-implement/`, `ws7-implement/`, `ws8-implement/`, `ws9-compose/` (including
  committed browser evidence under `evidence/`) and `ws10-independent/`.
- Run the package tests from `packages/site-spec/` with `npm test` (or `node --test`); the existing
  `site-spec` CI job runs the same commands with no install step.
- [`scaffold/skeleton.test.mjs`](scaffold/skeleton.test.mjs) checks the manifest, config, entry
  point, wired slice exports, router and start command.
