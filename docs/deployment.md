# Deployment

PulseWatch compiles into a standalone Node.js 22 production build: static web assets in `dist/` and a bundled Express server in `dist-server/server.mjs` (kept outside `dist/` so server code is never served publicly).

## Environment Variables

Copy `.env.example` and configure these values in your host platform (never commit `.env`):

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | Auto-set | Port to listen on (defaults to `3000`; injected by Cloud Run, Render, Railway, Fly.io) |
| `HOST` | Optional | Bind address (defaults to `0.0.0.0`) |
| `PUBLIC_SITE_URL` | Recommended | Custom domain origin (e.g. `https://status.example.com`). Overrides `APP_URL` for canonical links, `og:url`, `og:image`, `robots.txt`, and `sitemap.xml` |
| `APP_URL` | Recommended | Fallback public origin injected by hosting platforms |
| `WORKER_DATA_PATH` | Recommended | Persistent file path for background worker snapshots (e.g. `/data/pulsewatch-worker.json`) |
| `GEMINI_API_KEY` | Optional | Server-side Gemini API key if AI features are enabled |

## Build & Run Commands

```bash
npm run lint         # TypeScript type-check
npm run lint:rules   # ESLint check for firestore.rules
npm test             # Run badge, metrics, and feature unit tests
npm run build        # Build dist/ (Vite) + dist-server/server.mjs (esbuild)
npm start            # Start production Express server
```

## Platform Guides

### 1. Google Cloud Run / Any Container Host
The multi-stage non-root `Dockerfile` builds both bundles, prunes dev dependencies, exposes port `3000`, and defines a health check against `/api/health`.

```bash
docker build -t pulsewatch:latest .
docker run --rm -p 3000:3000 --env-file .env -v pulsewatch_data:/data pulsewatch:latest
```

For Cloud Run, deploy directly from source or Artifact Registry and set `APP_URL` / `PUBLIC_SITE_URL`.

### 2. Self-Hosted VPS (Docker Compose)
Use `docker-compose.yml` for one-command deployment with automatic restarts and persistent `/data` storage:

```bash
cp .env.example .env
# Edit .env with PUBLIC_SITE_URL / APP_URL
docker compose up -d --build
```

Put Nginx, Caddy, or Traefik in front for TLS termination and forwarded IP headers (`trust proxy` is enabled).

### 3. Render
Connect the repository and Render automatically detects `render.yaml` (`buildCommand`, `startCommand`, `/api/health` check, and persistent `/data` disk). Fill in `APP_URL` and/or `PUBLIC_SITE_URL`.

### 4. Fly.io
Create the persistent volume once and deploy using `fly.toml`:

```bash
fly volumes create pulsewatch_data --region sin --size 1
fly secrets set PUBLIC_SITE_URL=https://your-domain.com
fly deploy
```

### 5. Railway / Procfile Hosts
`Procfile` defines `web: npm start`. Set `NODE_ENV=production`, `APP_URL` / `PUBLIC_SITE_URL`, and optionally attach a volume at `/data` with `WORKER_DATA_PATH=/data/pulsewatch-worker.json`.

## Automated Firebase Rules & Indexes Deployment

`firebase.json` and `.firebaserc` bind Firestore deploys directly to:
- **Project**: `gen-lang-client-0922931418`
- **Database**: `ai-studio-f83ae222-f5de-4d20-be08-59c9fb18d863`

### Manual CLI Deploy
```bash
npm run lint:rules
npx firebase-tools deploy --only firestore:rules,firestore:indexes
```

### Automated GitHub Actions Deploy
`.github/workflows/firebase-deploy.yml` automatically lints and deploys whenever `firestore.rules`, `firestore.indexes.json`, `firebase.json`, or `.firebaserc` change on `main` (or when triggered manually).

1. Create a Google Cloud service account key with Firebase Rules & Firestore Index deploy permissions.
2. Save the JSON contents as a GitHub Actions secret named `FIREBASE_SERVICE_ACCOUNT`.

(If the secret is not yet configured, the workflow still safely lints your rules and skips deploy.)

## Health, SEO & Pre-Launch Checklist

- **Health probe**: `GET /api/health` (returns `{ status: "ok", service: "pulsewatch", env, uptimeSeconds, timestamp }`)
- **SEO endpoints**: `GET /robots.txt` and `GET /sitemap.xml` dynamically use `PUBLIC_SITE_URL` → `APP_URL` → forwarded host
- **Brand assets**: `/brand/favicon.svg` and `/brand/pulsewatch-repo-banner.jpg` return HTTP `200`
- **Graceful shutdown**: `SIGTERM` and `SIGINT` stop timers, flush the worker snapshot atomically (`0600` permissions), and close active connections
- [ ] `npm run lint`, `npm run lint:rules`, `npm test`, and `npm run build` pass (enforced by `.github/workflows/ci.yml`)
