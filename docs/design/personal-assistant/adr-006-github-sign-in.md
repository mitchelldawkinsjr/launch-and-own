# ADR-006: Launch the assistant in four presses, with GitHub sign-in

- **Status:** **Flow chosen by the owner, 2027-01-01** ("GitHub sign-in, 4 presses"). Independent security review is still needed before the flag goes on. Merge, deploy and flag-on are separate owner decisions.
- **Relates to:** #165, #195, #238, ADR-001 (hosted bootstrap amendment), ADR-002 (A2, private App per customer)
- **Gate:** `OPTION_ASSISTANT_GITHUB_SIGNIN_ENABLED` (absent means off). `ASSISTANT_GITHUB_SIGNIN_PILOT_IDS` opens it for the listed numeric GitHub user ids only, for the owner test.

## Context
Counted from the code, the hosted setup takes 23 actions: 15 in Launch & Own and the assistant's own pages, two at Cloudflare, four at GitHub and two trips back to an earlier tab. Cloudflare Access causes most of them. An account that has never used Zero Trust must also choose a team name, a plan and a payment method first, even on the Free plan ([Cloudflare One setup](https://developers.cloudflare.com/cloudflare-one/setup), read 2026-12-31).

## Decision
| # | Press | Where | What then runs by itself |
| --- | --- | --- | --- |
| 1 | Add private assistant | Launch & Own, under the exact plan | Records the approval |
| 2 | Authorize | Cloudflare | Repository, database, Worker, key-encryption key, reviewed app, workers.dev address, health check |
| 3 | Create GitHub App | GitHub | The customer's Worker exchanges the code and stores the App key encrypted |
| 4 | Install & authorize | GitHub, website repository preselected | Install check, owner check, session |

Two and two is the floor while the keys stay with the customer: Cloudflare needs its own consent, and GitHub has no way to create or install an App without the owner.

The private App that edits the site also signs the owner in (`request_oauth_on_install`). The Worker accepts one numeric GitHub user id, fixed when it is deployed. Cloudflare Access is not used in this mode.

## What changes in protection
**Given up**
- Access stood in front of the Worker. Now the Worker's own sign-in page is reachable by anyone, and the Worker alone turns strangers away. Before, it also checked every request itself, so this removes one of two layers.
- Requests from strangers reach the Worker and use the account's request allowance. Without a session cookie, editor and status routes cost no database read. The sign-in and setup routes do read the database, and a repeated setup callback can make GitHub calls until the App is stored.
- The App's client secret is now kept, encrypted with the key-encryption key in the customer's database, because sign-in needs it. ADR-002 discarded it.
- Access offered other identity providers and its own login log. This mode has neither.
- One approval covers the whole plan instead of one per step.

**Gained**
- Launch & Own no longer asks for `access.write`, `access-org.read`, `access.read` or `user-details.read`.
- No Zero Trust account or payment card is needed.
- The Cloudflare permission is used within one run and is stored for at most 15 minutes, with no refresh token.

**Unchanged:** Launch & Own never holds the App key, client secret, user token or session, and the assistant works with Launch & Own offline.

## Controls
| Risk | Control |
| --- | --- |
| A stranger opens setup first | Only a private App owned by the configured owner id is stored. A failed try stores nothing, so it can't lock the owner out, and nobody can replace or remove a stored App without the owner's approval in Launch & Own. |
| App deleted on GitHub, or assistant removed | "Set up again" in Launch & Own: a new approval and Cloudflare permission, then a new App. |
| Code injection or login CSRF | `state` and PKCE verifier in a sealed, HttpOnly, `__Host-` cookie, cleared after use, 10 minutes for sign-in and 60 for setup. GitHub accepts each code once. The code GitHub sends after an install has no `state` of ours, so it is never exchanged; a fresh sign-in follows. |
| Stolen session | Random 256-bit id, only its hash stored, 24 hours, deleted on sign-out. The form token is bound to the session. |
| User token leak | Used once to read the numeric id, then revoked. Never stored. Worker request logs stay off. |
| Wrong repository choice | The existing exact-repository check must pass before the editor opens. |
| Mixed settings | Any Access or legacy App setting next to `OWNER_AUTH`, or an unknown value, keeps every route at 503. |
| Overwriting an assistant | The run refuses a Worker it doesn't recognise, before it writes to it, and checks again just before the upload so two runs can't replace each other's key. An Access-based assistant is left as it is. |
| Old or unreviewed app | The pinned digest must match, and the bundle must contain this gate. |

## Not verified yet
- On a real account: that GitHub shows install and authorize as one press, that the repository is preselected, and whether GitHub asks for the password again.
- Whether GitHub's anonymous App lookup is often rate limited from Workers. An unclear answer is accepted here; a confirmed public App is refused.
- How long a brand-new workers.dev address takes to answer. Setup then shows a link instead of moving on by itself.
- That the registered Cloudflare client accepts only the three base assistant permissions.

## Release order
1. Merge this source with the flag absent.
2. Rebuild the bundle from that commit and pin its SHA and digest (`node scripts/bundle-assistant-app.mjs`).
3. Deploy with the owner's id as the only pilot id, after the owner approves that deploy, and test on a disposable site. Independent security review before any other customer.
4. Owner decides on the flag. No onboarding migration is needed.
