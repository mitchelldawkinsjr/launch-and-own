# Academy (LearnHouse) deploy

Push to `main` that touches `academy/**` or `.github/workflows/deploy-academy-vps.yml` runs the Academy deploy workflow. Markdown-only pushes do not deploy. **Run workflow** on the Actions tab rebuilds the current `main`.

Public site: https://academy.360web.cloud  
Container (proxy target): `launch-and-own-academy-app`  
Loopback on the VPS: `127.0.0.1:8041`  
VPS directory: `/opt/360ws/clients/docker-app/launch-and-own-academy/`  
Proxy forwards to `http://launch-and-own-academy-app:80` on Docker network `360ws-network`.

Pinned image: `ghcr.io/learnhouse/app:1.4.5` (Community Edition, stable).

## After `up`

none (LearnHouse runs migrations on first boot).

## Secrets

GitHub Actions (same as other mitch-cloud apps): `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`. Optional: `VPS_SSH_PORT`, `SLACK_WEBHOOK`.

VPS-only file (never commit, never rsync-overwrite):  
`/opt/360ws/clients/docker-app/launch-and-own-academy/.env`  
Start from `academy/env.example`. Set admin password, Postgres password, JWT/NextAuth secrets, and keep SQL/Redis URLs consistent with those passwords.

## Data that must survive deploys

rsync uses `--delete` on the `academy/` tree only. Docker named volumes hold DB, Redis, and uploaded content:

- `launch_and_own_academy_db`
- `launch_and_own_academy_redis`
- `launch_and_own_academy_content`

Backup with `npx learnhouse backup` from an install that points at this directory, or `docker run`/`pg_dump` against the db container. Restore off-host.

## Operator notes

- TLS ends at Nginx Proxy Manager (`--https manual` in LearnHouse terms).
- Collaboration websocket path `/collab` requires websocket support on the proxy host.
- Health: `GET /api/v1/health` (API reachable + DB).
- First login: `LEARNHOUSE_INITIAL_ADMIN_EMAIL` / `LEARNHOUSE_INITIAL_ADMIN_PASSWORD` from `.env`.
- Do not combine Jitsi on this host without a capacity check (see Academy master plan).

## Course pack

Content lives in `academy/course/` (22 lessons, 4 chapters). Seed or refresh with `academy/scripts/seed-course.py` (see `academy/course/README.md`). Branding SVGs are placeholders — export PNG and upload under Organization → Branding.
