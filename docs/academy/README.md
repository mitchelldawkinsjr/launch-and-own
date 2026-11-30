# Launch & Own Academy — production desk

Owner-requested workstream #235. This is a documentation-only production system for public YouTube tutorials reused as LearnHouse lessons. It is not a new product surface.

## Start here
1. Read [editorial brief](MASTER-PROMPT.md) and [episode template](EPISODE-TEMPLATE.md).
2. Review [curriculum and recording gates](CURRICULUM.md) against the current [release matrix](../../distribution/release-matrix.json) and [release contract](../AGENT_DISTRIBUTION_RELEASE.md).
3. Rehearse episodes [01](episodes/01-launch-roadmap.md), [02](episodes/02-website-ownership.md), [03](episodes/03-business-website-brief.md) in order.
4. Record with a dedicated demo browser, script on a second display, and 1080p/30 OBS scenes: CAM, PIP (bottom-right), SCREEN, TITLE, PRIVACY, EXPLAINER, CTA. Verify actual UI before capturing it. Never expose credentials or real customer material.
5. Upload unlisted for QA; correct captions, actual chapters and description links, then publish publicly and embed the same video in LearnHouse. The course assignment and quiz are separate from the video. Update mutable links, price cards and UI corrections without changing the evergreen recording.
6. To generate the next batch, give your authoring agent MASTER-PROMPT.md, EPISODE-TEMPLATE.md, CURRICULUM.md, the last approved episode and the current release evidence. Request 3 episodes max, then review by the rubric. Open a docs PR; never change release status from an Academy PR.

Use Cedar & Bloom Studio, a fictional floral design studio. A local mockup is not a live customer site; label it clearly. Record with a disposable owner-controlled account if a later lesson needs provider authorization.

Commercial policy: DIY free to use subject to provider costs/limits; guided workshop $99; done-for-you $299 for the first five successfully completed handoffs, then $399. Track completed handoffs, not mere payments. Temporary offers belong on landing pages or replaceable graphics; never voice them in evergreen lessons. A custom domain, paid AI or extra provider usage can cost money. Do not promise launch success or unreleased services. Product tagline: Describe it. Launch it. Own it. Academy editorial tagline: Build it. Launch it. Own it.

## Status
Episodes 01–03: written, pending owner table read, capture rehearsal and publication. No footage or LMS records created here. No runtime changes. Run repository QA in CI before merge.
