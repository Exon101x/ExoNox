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
  <a href="./docs/getting-started.md">Getting Started</a> ·
  <a href="./docs/architecture.md">Architecture</a> ·
  <a href="./docs/api-reference.md">API Reference</a> ·
  <a href="./docs/database-and-rules.md">Database &amp; Rules</a> ·
  <a href="./docs/status-badges-and-branding.md">Badges &amp; Brand</a>
</p>

<p align="center">
  <img alt="PulseWatch — Calm API Uptime & Status Pages" src="./public/brand/pulsewatch-repo-banner.jpg" width="100%" />
</p>

<p align="center">
  <strong>License:</strong> MIT &nbsp;·&nbsp;
  <strong>Runtime:</strong> Node.js 20+ &nbsp;·&nbsp;
  <strong>Stack:</strong> React 19 · TypeScript · Tailwind CSS · Express · Firebase
</p>

---

## About

**PulseWatch** is an open developer API uptime monitoring console and public status page studio. Watch HTTP/HTTPS, TCP, DNS, and cron heartbeat endpoints, assert JSON response paths, track `p50 / p95 / p99` latency and SSL expiration, suppress alert noise with two-strike anti-flapping and quiet hours, escalate real outages via Slack, Discord, Telegram, webhooks, or Expo push, and share branded public status pages with live SVG badges.

- **Category**: Developer Tools · Observability · Site Reliability
- **License**: MIT
- **Primary Languages**: TypeScript, CSS, HTML
- **Social Preview**: `public/brand/pulsewatch-repo-banner.jpg`

**Tags / Topics**:
`uptime-monitoring` `status-page` `api-monitoring` `incident-management` `cron-monitoring` `heartbeat` `latency-tracking` `webhooks` `ssl-monitoring` `observability` `developer-tools` `react` `typescript` `express` `tailwindcss` `firebase` `firestore`

## Highlights

- **Multi-Protocol Monitoring**: HTTP/HTTPS, TCP, DNS, and live **Heartbeat / Cron check-in** endpoints (`ALL /api/heartbeat/:token`) with configurable grace periods.
- **Anti-Flapping & Deep Assertions**: Configurable consecutive failure thresholds (two-strike default), keyword matching, prototype-safe **JSON path assertions**, and slow-latency failure toggles.
- **Telemetry & Percentiles**: Real-time `p50 / p95 / p99` latency tracking, SSL certificate expiration monitoring, SLA error budgets, and CSV/RSS/JSON exports.
- **Calm Alerting & Escalation**: Slack, Discord, Telegram, generic webhooks, and mobile Expo push notifications with **quiet hours** and **multi-step incident escalation**.
- **Public Status Pages & Live Badges**: Brandable status pages (`/status/:slug`), unlisted by default, with maintenance windows, incident timelines, subscriber CSV exports, and customizable SVG badges (`/api/badge`).
- **External REST API v1**: Query live status, monitors, and incidents with SHA-256 hashed `pw_live_...` API keys via `Authorization: Bearer` or `X-API-Key`.
- **Shared Workspaces & RBAC**: Invite teammates by email with `OWNER`, `MEMBER`, and `VIEWER` permissions enforced by Firestore security rules.
- **Fast Keyboard Workflow**: Built-in Command Palette (`⌘K` / `Ctrl+K`), quick navigation chords (`G` + key), and refined dark obsidian & light console modes.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Start development server (Express + Vite on port 3000)
npm run dev
```

For full setup details (including Firebase Auth, Firestore configuration, and tests), see **[docs/getting-started.md](./docs/getting-started.md)**.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run Express + Vite middleware dev server (`tsx server.ts`) |
| `npm run build` | Build production client (`dist/`) and server bundle (`dist-server/server.mjs`) |
| `npm start` | Start production Express server (`node dist-server/server.mjs`) |
| `npm run lint` | Type-check the TypeScript codebase (`tsc --noEmit`) |
| `npm run lint:rules` | Lint Firestore security rules (`eslint firestore.rules`) |
| `npm test` | Run badge, metrics, anti-flapping, SLA, and JSON assertion unit tests |

## Project Structure

```text
.
├── .github/                  # Issue & pull request templates
├── docs/                     # Architecture, API, database, deployment & security docs
├── public/brand/             # Vector SVGs, raster logos, favicon, and repo banner
├── src/
│   ├── assets/images/        # Generated raster artwork and hero visuals
│   ├── components/           # Console views, public site pages, modals & UI widgets
│   ├── lib/                  # API client, Firebase init, metrics, assertions & helpers
│   ├── types/                # Shared TypeScript domain interfaces & route unions
│   ├── App.tsx               # App shell, routing, state orchestration & shortcuts
│   ├── index.css             # Tailwind v4 styles, dark obsidian & light themes
│   └── main.tsx              # React entry point
├── tests/                    # Node assert unit tests executed via tsx
├── server.ts                 # Express API, probe runner, heartbeat & background worker
├── firebase-blueprint.json   # Firestore schema blueprint
├── firestore.rules           # Row-level & role-based Firestore security rules
├── firestore.indexes.json    # Composite Firestore index definitions
└── package.json              # Scripts and dependencies
```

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
| [Project Metadata & Tags](./docs/project-metadata.md) | GitHub About description, topics/tags, and SEO blurbs |
| [Security Specification](./docs/security-spec.md) | Data invariants and adversarial payload tests |

## Contributing & Security

- Please read **[CONTRIBUTING.md](./CONTRIBUTING.md)** before opening a pull request.
- Report security issues privately following **[SECURITY.md](./SECURITY.md)**.
- Track notable changes in **[CHANGELOG.md](./CHANGELOG.md)**.

## License

Released under the [MIT License](./LICENSE).
