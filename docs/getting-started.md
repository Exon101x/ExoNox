# Getting Started

This guide walks through running PulseWatch locally, verifying changes, and building for production.

## Prerequisites

- **Node.js** 20 or newer (recommended for `tsx`, Vite 8, and TypeScript 7)
- **npm** (or Bun, as `bun.lock` is also present)
- A configured Firebase project (Auth + Firestore) for authenticated workspace flows

## 1. Install Dependencies

```bash
npm install
```

## 2. Configure Environment Variables

Copy the example environment file:

```bash
cp .env.example .env
```

Variables in `.env.example`:

| Variable | Description |
| --- | --- |
| `GEMINI_API_KEY` | Optional server-side Gemini API key (configured via Secrets panel in hosted environments) |
| `APP_URL` | Public base URL where the app is served (used for self-referential links and API docs) |

Never commit `.env` or private service account keys to source control.

## 3. Run the Development Server

```bash
npm run dev
```

This runs `tsx server.ts`, which starts Express on **port `3000`** and mounts Vite middleware in development mode. Both the React SPA and all `/api/*` endpoints are served from the same origin:

- App & public pages: `http://localhost:3000`
- Brand Kit: `http://localhost:3000/brand`
- Live demo status page: `http://localhost:3000/status/demo`
- Health check: `http://localhost:3000/api/health`

## 4. Verify Code, Rules & Tests

```bash
# Type check
npm run lint

# Production bundle
npm run build

# Unit tests (Node assert runner via tsx)
npx tsx tests/badge.test.ts
npx tsx tests/metrics.test.ts
npx tsx tests/features.test.ts

# Firestore security rules lint
npx eslint firestore.rules
```

## Next Steps

- Explore [Architecture](./architecture.md) to learn how the console, server worker, and Firestore fit together.
- Review [API Reference](./api-reference.md) to integrate heartbeats, badges, and REST API v1 keys.
