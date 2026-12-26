<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/brand/pulsewatch-lockup-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/brand/pulsewatch-lockup-light.svg" />
    <img alt="ExoNox" src="./public/brand/pulsewatch-lockup-dark.svg" width="280" />
  </picture>
</p>

<p align="center">
  <strong>Calm API uptime monitoring, latency percentiles, incident escalation, and public status pages.</strong>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#security--code-scanning">Security</a> ·
  <a href="#deployment">Deployment</a> ·
  <a href="#project-structure">Structure</a> ·
  <a href="#documentation">Docs</a>
</p>

<p align="center">
  <img alt="ExoNox — Calm API Uptime & Status Pages" src="./public/brand/pulsewatch-repo-banner.svg" width="100%" />
</p>

<p align="center">
  <strong>License:</strong> MIT &nbsp;·&nbsp;
  <strong>Runtime:</strong> Node.js 22+ &nbsp;·&nbsp;
  <strong>Stack:</strong> React 19 · TypeScript · Tailwind CSS v4 · Express · Firebase
</p>

---

## Table of Contents

1. [Overview](#overview)
2. [Features](#features)
3. [Tech Stack](#tech-stack)
4. [Quick Start](#quick-start)
5. [Environment Variables](#environment-variables)
6. [Available Scripts](#available-scripts)
7. [Security & Code Scanning](#security--code-scanning)
8. [Deployment](#deployment)
9. [Project Structure](#project-structure)
10. [Documentation](#documentation)
11. [Contributing & License](#contributing--license)

---

## Overview

**ExoNox** is an open, self-hostable developer monitoring console and public status page studio. It pairs a calm, responsive React interface with a hardened Express backend and Firebase (Auth + Cloud Firestore) to verify endpoints continuously, suppress alert noise, and publish sanitized status broadsheets.

---

## Features

| Area | Capabilities |
| --- | --- |
| **Monitoring & Assertions** | HTTP/HTTPS, TCP, DNS, and live **Heartbeat / Cron check-ins** (`ALL /api/heartbeat/:token`) with two-strike anti-flapping, keyword matching, prototype-safe **JSON path assertions**, and slow-latency triggers. |
| **Telemetry & SLA** | Live `p50 / p95 / p99` latency percentiles, TLS/SSL expiry warnings, SLA error budgets, and CSV/JSON/RSS exports. |
| **Alerting & Escalation** | Slack, Discord, Telegram, generic JSON webhooks, and Expo push alerts with exponential backoff, timezone-aware **quiet hours**, **multi-step escalation**, and scheduled **maintenance windows**. |
| **Public Status & Badges** | Brandable light-mode status pages (`/status/:slug`), unlisted by default, with component groups, postmortems, subscriber exports, and live SVG status badges (`/api/badge`). |
| **API & Workspaces** | Read-only **REST API v1** authenticated with SHA-256 hashed `pw_live_...` keys (`Authorization: Bearer` or `X-API-Key`), plus shared workspaces with `OWNER`, `MEMBER`, and `VIEWER` RBAC enforced in Firestore rules. |
| **Console Experience** | Mobile-to-desktop responsive layout, dark obsidian and light modes, Command Palette (`⌘K` / `Ctrl+K`), keyboard chords (`G` + key), and the interactive status companion. |

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, Recharts, Lucide Icons |
| **Styling** | Tailwind CSS v4, obsidian dark & light themes, fluid `clamp()` typography |
| **Backend** | Express, `tsx` (dev), `esbuild` (production server bundle), background check worker |
| **Database & Auth** | Firebase Authentication, Cloud Firestore, row-level RBAC security rules |
| **Quality & Security** | Node assert tests (`tsx`), `tsc --noEmit`, ESLint rules linter, Dependabot, CodeQL, Dependency Review |

---

## Quick Start

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Create local environment file
cp .env.example .env

# 3. Start Express + Vite dev server on http://localhost:3000
npm run dev
```

Run the full verification suite before opening a pull request or deploying:

```bash
npm run lint && npm run lint:rules && npm test && npm run build
```

For Firebase Auth and Cloud Firestore setup instructions, see **[docs/getting-started.md](./docs/getting-started.md)**.

---

## Environment Variables

Copy `.env.example` to `.env` and configure values appropriate for your host:

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | Optional | HTTP port for Express (defaults to `3000`). |
| `PUBLIC_SITE_URL` / `APP_URL` | Recommended | Canonical public origin used for RSS/sitemap URLs and origin checks. |
| `WORKER_DATA_PATH` | Recommended | Persistent file path for background worker snapshots (e.g. `/data/pulsewatch-worker.json`). |
| `WORKER_ENCRYPTION_KEY` | Recommended (prod) | Secret (`16+` chars, e.g. `openssl rand -hex 32`) enabling AES-256-GCM encryption for worker snapshots at rest. |

> Never commit `.env` files, service-account keys, or webhook tokens to version control.

---

## Available Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Express + Vite middleware dev server (`tsx server.ts`) |
| `npm run build` | Build production client (`dist/`) and server bundle (`dist-server/server.mjs`) |
| `npm run build:server` | Bundle `server.ts` with `esbuild` into `dist-server/server.mjs` |
| `npm start` | Start production Express server (`node dist-server/server.mjs`) |
| `npm run lint` | Type-check TypeScript (`tsc --noEmit`) |
| `npm run lint:rules` | Lint Firestore security rules (`eslint firestore.rules`) |
| `npm test` | Run badge, metrics, feature, and backend security unit tests |
| `npm run clean` | Remove `dist/` and `dist-server/` build artifacts |

---

## Security & Code Scanning

### Runtime Protections
- **Preview-safe security headers & CSP**: Strict script/object/base-URI/form-action guards while supporting preview iframes, Google Sign-In popups, and Firestore streaming/WebSockets.
- **Rate limiting & abuse cooldowns**: Sliding-window throttling on public badge/feed endpoints plus temporary IP cooldowns after repeated auth or heartbeat-token failures.
- **Origin & payload enforcement**: Cross-origin checks and `application/json` content-type validation on mutating API routes with clean `{ error, code }` responses and `Cache-Control: no-store` on private endpoints.
- **Encrypted snapshots at rest**: Optional AES-256-GCM envelope encryption (scrypt-derived key, random salt & IV, auth tag verification) via `WORKER_ENCRYPTION_KEY`.
- **Redacted structured logging**: Single-line JSON security events with automatic redaction of tokens, API keys, webhook URLs, and emails.

### Automated Repository Security
- **Dependabot** ([`.github/dependabot.yml`](./.github/dependabot.yml)): Weekly grouped updates for npm, GitHub Actions, and Docker base images.
- **CodeQL Scanning** ([`.github/workflows/codeql.yml`](./.github/workflows/codeql.yml)): Automated `security-and-quality` static analysis for TypeScript/JavaScript and GitHub Actions workflows on push, PR, and weekly schedule.
- **Dependency Review** ([`.github/workflows/dependency-review.yml`](./.github/workflows/dependency-review.yml)): Blocks pull requests introducing high-severity vulnerable dependencies.
- **CI Verification** ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)): Least-privilege workflow running type checks, Firestore rules linting, unit tests, and full production builds.

See **[SECURITY.md](./SECURITY.md)** to report vulnerabilities privately, and enable **Secret scanning** and **Push protection** in GitHub **Settings → Code security** after pushing.

---

## Deployment

ExoNox includes ready-to-use configs for major hosting platforms:

| Target | Configuration | Guide |
| --- | --- | --- |
| **Docker / Cloud Run** | `Dockerfile`, `.dockerignore`, `docker-compose.yml` | [docs/deployment.md](./docs/deployment.md) |
| **Render** | `render.yaml` | [docs/deployment.md](./docs/deployment.md) |
| **Fly.io** | `fly.toml` | [docs/deployment.md](./docs/deployment.md) |
| **Railway / PaaS** | `Procfile` (`npm start`) | [docs/deployment.md](./docs/deployment.md) |
| **Firebase Rules & Indexes** | `firebase.json`, `.firebaserc`, `.github/workflows/firebase-deploy.yml` | [docs/database-and-rules.md](./docs/database-and-rules.md) |

Endpoints: `GET /api/health` · `GET /robots.txt` · `GET /sitemap.xml`.

---

## Project Structure

```text
.
├── .github/
│   ├── ISSUE_TEMPLATE/             # Bug report & feature request templates
│   ├── workflows/
│   │   ├── ci.yml                  # Type-check, rules lint, tests & build
│   │   ├── codeql.yml              # CodeQL security-and-quality scanning
│   │   ├── dependency-review.yml   # PR vulnerable dependency gate
│   │   ├── firebase-deploy.yml     # Firestore rules & index deployment
│   │   └── sync-repo-about.yml     # Optional GitHub metadata sync
│   ├── dependabot.yml              # Weekly npm, Actions & Docker updates
│   ├── pull_request_template.md
│   └── settings.yml                # Repository metadata & security defaults
├── docs/                           # Guides for setup, API, DB, deploy & security
├── public/
│   ├── brand/                      # Vector SVGs, favicon & brand assets
│   └── site.webmanifest            # Web app manifest
├── src/
│   ├── assets/images/              # Generated illustrations & visual scenes
│   ├── components/                 # Console views, public pages & modals
│   ├── lib/
│   │   ├── server-security.ts      # Crypto, CSP, origin, redaction & throttling
│   │   ├── firebase.ts             # Firebase client init & auth fetch wrapper
│   │   └── ...                     # API client, metrics, assertions & helpers
│   ├── types/                      # Shared TypeScript interfaces & routes
│   ├── App.tsx                     # App shell, routing & state orchestration
│   ├── index.css                   # Tailwind v4 theme, fluid type & motion
│   └── main.tsx                    # React entry point
├── tests/                          # Unit tests (badge, metrics, features, security)
├── server.ts                       # Express API, probe runner & background worker
├── firebase.json                   # Firebase project & database target config
├── firebase-blueprint.json         # Firestore schema blueprint
├── firestore.rules                 # Row-level & role-based security rules
├── firestore.indexes.json          # Composite Firestore indexes
├── Dockerfile                      # Multi-stage Node 22 slim production image
├── docker-compose.yml              # Local container setup with persistent volume
├── render.yaml                     # Render deployment blueprint
├── fly.toml                        # Fly.io deployment config
├── Procfile                        # PaaS start command
└── package.json                    # Scripts, metadata & dependencies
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
| [Status Badges & Branding](./docs/status-badges-and-branding.md) | Live badge builder parameters and brand assets |
| [Deployment](./docs/deployment.md) | Production builds, hosting checklist, and health checks |
| [Project Metadata & Tags](./docs/project-metadata.md) | Copy-ready descriptions, GitHub topics, and SEO metadata |
| [Security Specification](./docs/security-spec.md) | Data invariants and adversarial payload tests |

---

## Contributing & License

- Read **[CONTRIBUTING.md](./CONTRIBUTING.md)** before submitting pull requests.
- Report vulnerabilities privately via **[SECURITY.md](./SECURITY.md)**.
- Track releases in **[CHANGELOG.md](./CHANGELOG.md)**.
- Released under the **[MIT License](./LICENSE)**.
