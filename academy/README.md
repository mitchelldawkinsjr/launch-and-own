# Launch & Own Academy (LearnHouse CE)

Self-hosted LearnHouse Community Edition for `https://academy.360web.cloud`.

| Item | Value |
| --- | --- |
| Image | `ghcr.io/learnhouse/app:1.4.5` (pinned) |
| Proxy container | `launch-and-own-academy-app` |
| Loopback | `127.0.0.1:8041` |
| Org slug | `launch-and-own` |

Deploy docs: [../docs/academy-deploy.md](../docs/academy-deploy.md).

## Local files

- `docker-compose.prod.yml` — app, nginx edge, Postgres (pgvector), Redis
- `extra/nginx.prod.conf` — reverse proxy into the LearnHouse app container
- `env.example` — copy to VPS `.env` and fill secrets (do not commit `.env`)
- `learnhouse.config.json` — install metadata for operators

Generated originally with:

```bash
LEARNHOUSE_ADMIN_PASSWORD='…' npx learnhouse@latest setup --ci \
  --domain academy.360web.cloud \
  --https manual \
  --admin-email admin@360web.cloud \
  --org-name "Launch and Own Academy" \
  --org-slug launch-and-own \
  --channel stable \
  --no-start
```

Then adapted for mitch-cloud (`360ws-network`, loopback publish, stable volume names).

## Course content

See [course/README.md](course/README.md). Seed with:

```bash
ACADEMY_ADMIN_PASSWORD='…' python3 academy/scripts/seed-course.py
```

Live course (after seed): https://academy.360web.cloud/dash/courses
