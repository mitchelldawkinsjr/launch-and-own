# M3 assistant bundle candidate — 2026-12-08

Status: **generated candidate, not Domain-approved or deployed.**

| Evidence | Value |
| --- | --- |
| Source revision | `f086b7ac969be9f45d30b7f13e01c513e5ac5db5` |
| Wrangler | `4.168.0` |
| Worker JavaScript SHA-256 | `8c4d951772b03ce2366c911d4f8696e1aa7e738ae36da7a2f8f6c0f5fd76ea06` |
| Generated wrapper SHA-256 | `f4de1a0ede0f2d6db570f81c11744bf6f4eb1f977ab42c6466d119ec9e6bca3c` |
| Build evidence | [Read-only GitHub Actions job](https://github.com/mitchelldawkinsjr/launch-and-own/actions/runs/48073464726) |

The build ran the repository's existing Wrangler dry-run bundler against the exact merged source and verified both manifest route markers and JavaScript syntax. The resulting generated file was recovered from the build log; both SHA-256 digests were recomputed and matched. No deployment or provider credentials were required.

## Domain release checklist
- [ ] Independently review the customer-side manifest routes and approved bundle (ADR-002 A2), including key custody, failure recovery, and release provenance.
- [ ] Verify that the candidate SHA-256 matches the reviewed artifact; run product CI on the generated-file PR.
- [ ] Under separate authorization, apply additive onboarding migration 0016 to the exact onboarding D1 and verify the ledger/column and remote readiness.
- [ ] Confirm the registered Cloudflare client's eligibility for the required Access scopes. Do not infer eligibility from API token permission names or the existing Workers/D1/AI grant. Retain guided Access fallback.
- [ ] Set the following candidate values only after approval: `ASSISTANT_UPSTREAM_SHA=f086b7ac969be9f45d30b7f13e01c513e5ac5db5`, `ASSISTANT_MANIFEST_RELEASE_SHA=f086b7ac969be9f45d30b7f13e01c513e5ac5db5`, `ASSISTANT_MANIFEST_BUNDLE_SHA256=8c4d951772b03ce2366c911d4f8696e1aa7e738ae36da7a2f8f6c0f5fd76ea06`. Keep both new flags off until authorized pilot.
- [ ] Run an authorized disposable-account install, then independent customer acceptance, documenting exact deployed source, Access owner login, GitHub App/repo verification, edit/publish and central-offline operation. Automatic Access policy creation still requires a durable exact approval ledger and trusted owner-subject proof.
- [ ] Review the release matrix before any availability promotion.

No configuration values, production migration, OAuth permission changes, paid resources or activation flags were modified by this candidate.
