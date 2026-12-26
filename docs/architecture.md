# Architecture

PulseWatch is a full-stack TypeScript application combining a React 19 + Vite single-page app with an Express backend (`server.ts`) and Firebase (Authentication + Cloud Firestore).

## High-Level System Map

```text
Browser (React 19 + Tailwind v4 SPA)
   ├── Public website & /status/:slug views (unauthenticated reads on sanitized public collections)
   ├── Brand Kit (/brand) serving static SVG & JPG assets from /public/brand/
   ├── Authenticated Console (monitors, incidents, maintenance, alerts, API keys, teams)
   └── Firebase SDK (Auth + Cloud Firestore real-time listeners)
          │
          ▼ (ID token / API key / public GET)
Express Backend (server.ts, port 3000)
   ├── /api/health                 Health check
   ├── /api/badge                  Dynamic escaped SVG status & uptime badges
   ├── /api/status-feed/demo.*     Demo JSON & RSS status feeds
   ├── /api/heartbeat/:token       Unauthenticated, token-scoped cron check-in endpoint
   ├── /api/v1/*                   External read-only REST API (SHA-256 hashed pw_live_ keys)
   ├── /api/probe                  Authenticated HTTP/TCP/DNS probe runner (SSRF-guarded)
   ├── /api/webhook, /api/push     Authenticated alert delivery relays
   └── /api/scheduler/*            In-memory background check worker sync & state
```

## Frontend Structure (`src/`)

| Folder / File | Responsibility |
| --- | --- |
| `src/App.tsx` | Top-level router, auth state, workspace switching, command palette, shortcuts, and console shell |
| `src/index.css` | Tailwind v4 theme tokens, dark obsidian aesthetic, and `.console-theme-light` overrides |
| `src/types/pulsewatch.ts` | Canonical TypeScript interfaces and route/navigation union types |
| `src/components/` | Feature views (`MonitorDetailView`, `IncidentsView`, `MaintenanceView`, `AlertChannelsView`, `ApiKeysView`, `StatusPageStudioView`, `TeamView`, `BrandKitView`, `CommandPalette`, etc.) |
| `src/lib/firebase.ts` | Firebase app, Auth, and Firestore initialization targeting the named database ID |
| `src/lib/pulsewatch-api.ts` | Core CRUD helpers for monitors, incidents, maintenance windows, channels, API keys, and public pages |
| `src/lib/workspace-api.ts` | Shared workspace invite and member queries/mutations |
| `src/lib/metrics.ts` | Uptime percentages, `p50/p95/p99` percentiles, anti-flapping, SLA budgets, quiet hours, CSV/RSS helpers |
| `src/lib/json-assert.ts` | Prototype-safe JSON path parser and assertion evaluator |
| `src/lib/badge.ts` | Badge URL builder, label/hex sanitization, SVG renderer, and Markdown/HTML snippet generator |
| `src/lib/url-safety.ts` | URL protocol and webhook destination safety checks |

## Key Design Decisions

1. **Named Firestore Database**: All client and server REST lookups target the named database configured in `firebase-applet-config.json` rather than `(default)`.
2. **Compact Telemetry Ring Buffers**: Recent latencies and daily uptime buckets live inline on each monitor document (bounded lengths) so dashboard reads stay fast and cheap.
3. **Two-Strike Anti-Flapping (Configurable)**: Transient blips do not page immediately; `consecutiveFailures` must reach `failureThreshold` before an incident opens.
4. **Sanitized Public Projection**: When a monitor or status page is marked public, safe display fields are mirrored under `publicStatusPages/{slug}` so public viewers never read private collections.
5. **Same-Origin Serving**: In dev, `server.ts` mounts Vite middleware; in production, `server.ts` serves `dist/` static files and falls back to `dist/index.html` for SPA routes.

## Keyboard Shortcuts

Available inside the authenticated console (disabled while typing inside form inputs):

| Shortcut | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Open command palette |
| `N` | Add a new monitor |
| `?` | Toggle keyboard shortcuts modal |
| `G` then `O` | Go to Overview |
| `G` then `M` | Go to Monitors |
| `G` then `I` | Go to Incidents |
| `G` then `S` | Go to Status Studio |
| `G` then `C` | Go to Alert Channels |
| `G` then `A` | Go to API Keys |
| `G` then `T` | Go to Team & Roles |
| `Esc` | Close active modal or command palette |
