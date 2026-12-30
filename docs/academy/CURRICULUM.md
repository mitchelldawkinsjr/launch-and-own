# Curriculum and release gates

Review before each batch: [matrix](../../distribution/release-matrix.json), [release guide](../AGENT_DISTRIBUTION_RELEASE.md), [tester guide](../BETA_TESTER_HANDOFF.md), [AGENTS](../../AGENTS.md). Snapshot 2026-11-28: browser manual and ZIP = deployed / hosted_beta / owner_live; site updates = deployed / hosted_beta / owner_live (visual editor not live); customer-owned assistant = merged / not_available / ci_only; connected ChatGPT/Claude publishing not available. Independent customer acceptance is pending. Do not infer release from merged code. Recheck current matrix before capturing and publishing.

| Episode | Outcome | Recording gate |
| --- | --- | --- |
| 01 | Understand build → preview → approve → publish roadmap | Conceptual; labeled demo only, beta caveat |
| 02 | Identify source/hosting/domain ownership | Conceptual; own demo or labeled diagram |
| 03 | Complete business website brief | Offline worksheet; no product dependency |
| 04 | Generate a static site using external AI | Verify chosen tool exports actual files; no paid AI assumption |
| 05 | Export/test static ZIP | Check importer source and current size/type constraints |
| 06 | Create GitHub account | Current official UI; privacy screen |
| 07 | Create Cloudflare account | Current official UI; privacy screen |
| 08 | Import built ZIP | Browser beta; owner rehearsal; disclose independent gate |
| 09 | Connect GitHub | Beta, expected scopes and installation checked |
| 10 | Connect Cloudflare | Beta, explicit account/consent; verify order vs current UI |
| 11 | Preview, approve and deploy | Beta; exact approval and commit/public bytes verification |
| 12 | Custom domain and HTTPS | Provider-only tutorial until integrated domain release verified |
| 13 | Contact forms and spam protection | Separate provider demo or wait for integrated release |
| 14 | Analytics | Provider-only demo; privacy/consent check |
| 15 | Reviewed website updates | Existing owner-live beta; visual editor not live; independent gate |
| 16 | Customer-owned assistant setup | HOLD #165; assistant access not_available |
| 17 | AI theme change | HOLD #165; exact proposed revision and preview |
| 18 | AI content change | HOLD #165; separate approval and verified publish |
| 19 | Undo website edit | HOLD for assistant UX; provider recovery concept only |
| 20 | Troubleshoot launch | Beta status and approved retry path; no secrets |
| 21 | Ownership and handoff | Explain verified outcomes; don't assert unverified handoffs |
| 22 | Pick DIY/guided/done-for-you | Current services verified; no temporary spoken prices |

IDs are stable; confirm actual onboarding order before recording episodes 08–11 (the tester guide currently places account connections before ZIP upload). The first three can be recorded without releasing any new feature. Preserve public video IDs and update Academy mapping after publication. Future batches are deliberately not generated until initial scripts are reviewed.

Provider reference links (reviewed 2026-11-28): [GitHub repositories](https://docs.github.com/en/repositories/creating-and-managing-repositories/about-repositories), [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/), [custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/). For actual assistant behavior use #165 and current imported-site contract, not marketing mockups.
