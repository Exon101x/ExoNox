<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/pulsewatch-lockup-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/pulsewatch-lockup-light.svg" />
    <img alt="PulseWatch" src="./public/brand/pulsewatch-lockup-dark.svg" width="280" />
  </picture>
</p>

<p align="center">
  <strong>Calm API uptime monitoring, latency percentiles, incident escalation, and public status pages.</strong>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#tech-stack">Stack</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#deployment">Deployment</a> ·
  <a href="#project-structure">Structure</a> ·
  <a href="#documentation">Docs</a>
</p>

<p align="center">
  <img alt="PulseWatch — Calm API Uptime & Status Pages" src="./public/brand/pulsewatch-repo-banner.jpg" width="100%" />
</p>

<p align="center">
  <strong>License:</strong> MIT &nbsp;·&nbsp;
  <strong>Runtime:</strong> Node.js 20+ &nbsp;·&nbsp;
  <strong>Stack:</strong> React 19 · TypeScript · Tailwind CSS v4 · Express · Firebase
</p>

---

## Features

### Monitoring & Assertions
- **Multi-Protocol Checks**: HTTP/HTTPS, TCP, DNS, and live **Heartbeat / Cron check-in** endpoints (`ALL /api/heartbeat/:token`) with configurable grace periods.
- **Anti-Flapping & Deep Validation**: Two-strike default failure threshold, keyword matching, prototype-safe **JSON path assertions**, and slow-latency failure triggers.
- **Telemetry & SLA Tracking**: Live `p50 / p95 / p99` response percentiles, SSL/TLS certificate expiry alerts, SLA error budgets, and CSV/RSS/JSON exports.

### Alerting & Incident Response
- **Multi-Channel Dispatch**: Slack, Discord, Telegram, generic JSON webhooks, and mobile Expo push notifications with exponential backoff retries.
- **Calm Operations**: Timezone-aware **quiet hours**, **multi-step incident escalation**, planned **maintenance windows**, and one-tap acknowledgment.

### Status Pages, API & Workspaces
- **Public Status Pages & Live Badges**: Brandable light-mode status pages (`/status/:slug`), unlisted by default, with component groups, postmortems, subscriber CSV exports, and customizable SVG badges (`/api/badge`).
- **REST API v1**: Read-only status, monitors, and incidents authenticated via SHA-256 hashed `pw_live_...` keys (`Authorization: Bearer` or `X-API-Key`).
- **Shared Workspaces & RBAC**: Invite teammates by email with `OWNER`, `MEMBER`, and `VIEWER` roles enforced by Firestore security rules.
- **Fast Console UX**: Fully responsive layout across mobile, tablet, and desktop, dark obsidian and light console modes, Command Palette (`⌘K` / `Ctrl+K`), keyboard chords (`G` + key), and the interactive **PulseBot** status companion.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, Recharts, Lucide Icons |
| **Styling** | Tailwind CSS v4, custom dark obsidian & light themes, fluid `clamp()` typography |
| **Backend** | Express, `tsx` (dev), `esbuild` (production server bundle), background check worker |
| **Database & Auth** | Firebase Authentication, Cloud Firestore, RBAC security rules |
| **Quality & Ops** | Node assert unit tests (`tsx`), `tsc --noEmit`, ESLint rules linter, GitHub Actions |

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Run the development server (Express + Vite on http://localhost:3000)
npm run dev
```

Verify everything before opening a pull request or deploying:

```bash
npm run lint && npm run lint:rules && npm test && npm run build
```

For Firebase Auth, Firestore setup, and environment variable details, see **[docs/getting-started.md](./docs/getting-started.md)**.

---

## Deployment

PulseWatch ships with production configs for multiple platforms and automated Firestore rule checks:

| Target | Configuration | Guide |
| --- | --- | --- |
| **Docker / Cloud Run** | `Dockerfile`, `.dockerignore`, `docker-compose.yml` | [docs/deployment.md](./docs/deployment.md) |
| **Render** | `render.yaml` | [docs/deployment.md](./docs/deployment.md) |
| **Fly.io** | `fly.toml` | [docs/deployment.md](./docs/deployment.md) |
| **Railway / PaaS** | `Procfile` (`npm start`) | [docs/deployment.md](./docs/deployment.md) |
| **Firebase Rules & Indexes** | `firebase.json`, `.firebaserc`, `.github/workflows/firebase-deploy.yml` | [docs/database-and-rules.md](./docs/database-and-rules.md) |

Production health endpoint: `GET /api/health` · Dynamic SEO endpoints: `GET /robots.txt`, `GET /sitemap.xml`.

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express + Vite middleware dev server (`tsx server.ts`) |
| `npm run build` | Build production client (`dist/`) and server bundle (`dist-server/server.mjs`) |
| `npm run build:server` | Bundle `server.ts` with `esbuild` into `dist-server/server.mjs` |
| `npm start` | Start production Express server (`node dist-server/server.mjs`) |
| `npm run lint` | Type-check TypeScript (`tsc --noEmit`) |
| `npm run lint:rules` | Lint Firestore security rules (`eslint firestore.rules`) |
| `npm test` | Run badge, metrics, anti-flapping, SLA, and JSON assertion unit tests |
| `npm run clean` | Remove `dist/` and `dist-server/` build artifacts |

---

## Project Structure

```text
.
├── .github/
│   ├── ISSUE_TEMPLATE/        # Bug report & feature request templates
│   ├── workflows/             # CI checks, Firebase rules deploy & optional metadata sync
│   ├── pull_request_template.md
│   └── settings.yml           # Repository settings & topic reference
├── docs/                      # Getting started, architecture, API, DB, deploy & security
├── public/
│   ├── brand/                 # Vector SVGs, raster logos, favicon & repo banner
│   └── site.webmanifest       # Web app manifest & icons
├── src/
│   ├── assets/images/         # Generated illustrations & PulseBot scenes
│   ├── components/            # Console views, public pages, modals, PulseBot & Brand Kit
│   ├── lib/                   # API client, Firebase init, metrics, assertions & helpers
│   ├── types/                 # Shared TypeScript interfaces & route unions
│   ├── App.tsx                # App shell, routing, state orchestration & shortcuts
│   ├── index.css              # Tailwind v4 styles, fluid type, themes & animations
│   └── main.tsx               # React entry point
├── tests/                     # Unit tests (badge, metrics, anti-flapping, SLA, assertions)
├── server.ts                  # Express API, probe runner, heartbeat & background worker
├── firebase.json              # Firebase config targeting the app's Firestore database
├── firebase-blueprint.json    # Firestore schema blueprint
├── firestore.rules            # Row-level & role-based Firestore security rules
├── firestore.indexes.json     # Composite Firestore index definitions
├── Dockerfile                 # Multi-stage production container build
├── docker-compose.yml         # Local containerized deployment with persistent volume
├── render.yaml                # Render deployment blueprint
├── fly.toml                   # Fly.io deployment config
├── Procfile                   # PaaS process command
└── package.json               # Scripts, metadata, keywords & dependencies
```

---

## Documentation

| Guide | Description |
| --- | --- |
| [Documentation Index](./docs/README.md) | Overview of all guides and references |
| [Getting Started](./docs/getting-started.md) | Local setup, env vars, tests, and first run |
| [Architecture](./docs/architecture.md) | SPA + Express + Firebase design and keyboard shortcuts |
| [API Reference](./docs/api-reference.md) | REST API v1, heartbeat check-ins, badges, and feeds |
| [Database & Rules](./docs/database-and-rules.md) | Firestore collections, indexes, and RBAC rules |
| [Status Badges & Branding](./docs/status-badges-and-branding.md) | Live badge builder parameters and Brand Kit assets |
| [Deployment](./docs/deployment.md) | Production builds, hosting checklist, and health checks |
| [Project Metadata & Tags](./docs/project-metadata.md) | Copy-ready descriptions, GitHub topics, and SEO metadata |
| [Security Specification](./docs/security-spec.md) | Data invariants and adversarial payload tests |

---

## Contributing & Security

- Read **[CONTRIBUTING.md](./CONTRIBUTING.md)** before opening a pull request.
- Report vulnerabilities privately following **[SECURITY.md](./SECURITY.md)**.
- Track releases and notable updates in **[CHANGELOG.md](./CHANGELOG.md)**.

## License

Released under the [MIT License](./LICENSE).
