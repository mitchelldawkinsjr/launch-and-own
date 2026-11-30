# Course pack — Launch & Own Academy

Ready-to-seed content for https://academy.360web.cloud.

| Path | Purpose |
| --- | --- |
| `course.json` | Course metadata, 4 chapters, 22 lessons |
| `lessons/L01.md` … `L22.md` | Learner pages (summary paragraph from script, YouTube slot, steps, practice, checklist) |
| `branding/*.svg` | Placeholder logos (export PNG for LearnHouse upload) |

## Chapters

1. **Roadmap & accounts** — L01–L07  
2. **Import & launch** — L08–L12  
3. **Forms, analytics & ownership** — L13–L15, L20–L22  
4. **Customer-owned AI** — L16–L19 (unpublished until AI gate)

YouTube IDs are empty until videos are recorded. The seed script attaches embeds automatically when `youtube_id` is filled in `course.json` / the registry.

## Seed into LearnHouse

```bash
cd /Users/mitchelldawkins/Projects/launch-and-own
ACADEMY_BASE_URL=https://academy.360web.cloud \
ACADEMY_ADMIN_EMAIL=admin@360web.cloud \
ACADEMY_ADMIN_PASSWORD='…' \
python3 academy/scripts/seed-course.py
```

Defaults: replace any existing course named “Launch & Own Academy”; keep AI lessons unpublished (`ACADEMY_PUBLISH_AI=0`).

## Branding in the UI

Organization → Settings → Branding:

1. Export `branding/wide-logo.svg` and `square-logo.svg` to PNG (≈400×200 and 512×512)
2. Upload logos + favicon
3. Theme: primary `#2563eb`, dark background `#0c0e16`
4. Turn off “Made with LearnHouse” watermark on pages
5. Sign-in welcome: `Sign in to Launch & Own Academy`

## After videos publish

1. Set each lesson’s `youtube_id` in `course.json` (and the studio lesson registry)
2. Re-run the seed script (or add embeds manually in the dashboard)
3. Update `academy_url` in the lesson registry to the live LearnHouse activity URLs
