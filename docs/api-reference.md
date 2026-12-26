# API Reference

All endpoints are served by `server.ts` on the same origin as the web app (default `http://localhost:3000`).

---

## Public Endpoints

### `GET /api/health`
Returns server health status. Used by uptime monitors and hosting checks.

### `GET /api/badge`
Generates a live, XML-escaped SVG status/uptime badge (`Content-Type: image/svg+xml`).

| Query Param | Default | Description |
| --- | --- | --- |
| `slug` | `""` | Public status page slug for live lookup (caches 30s) |
| `monitor` | `""` | Optional public monitor ID within the status page |
| `status` | `operational` | Fallback/override status (`operational`, `degraded`, `outage`, `maintenance`, `paused`, `unknown`) |
| `label` | `PulseWatch` | Custom left-side label (sanitized, max 40 chars) |
| `metric` | `status` | Display mode (`status`, `uptime24h`, `uptime7d`, `uptime30d`, `both`) |
| `uptime` | — | Explicit uptime percentage (`0`–`100`) when not using live lookup |
| `style` | `flat` | Badge style (`flat`, `flat-square`, `pill`, `classic`) |
| `theme` | `dark` | Theme (`dark`, `light`, `transparent`) |
| `color` | — | Optional custom 6-digit hex accent (`#2563EB`) |
| `dot` | `0` | Show live status indicator dot (`1` or `true`) |

### `GET /api/status-feed/demo.json` & `GET /api/status-feed/demo.xml`
Public JSON and RSS feeds for the built-in demo status page (`/status/demo`).

---

## Heartbeat / Cron Check-In

### `ALL /api/heartbeat/:token`
Records a successful check-in for a `HEARTBEAT`-type monitor. Accepts `GET`, `POST`, `HEAD`, etc. Rate-limited (`120 req/min` per IP).

- Token must match `^[a-zA-Z0-9_-]{12,64}$` and is verified in constant time.
- If the monitor was previously `DOWN`, a check-in automatically transitions it back to `UP` and closes the outage duration.
- Returns `404` for unknown or invalid tokens.

Example cron usage:
```bash
curl -fsS https://your-pulsewatch-host/api/heartbeat/<TOKEN>
```

---

## External REST API v1

Read-only endpoints authenticated with a workspace API key (`pw_live_...`). Keys are stored as SHA-256 hashes and verified in constant time.

Pass the key using either header:
```text
Authorization: Bearer pw_live_xxxxxxxxxxxxxxxx
# or
X-API-Key: pw_live_xxxxxxxxxxxxxxxx
```

Missing or invalid keys return `401 Unauthorized`.

### `GET /api/v1/status`
Returns overall workspace status and aggregate monitor/incident counts.

```json
{
  "title": "PulseWatch Workspace",
  "slug": "acme-api",
  "overallStatus": "OPERATIONAL",
  "summary": {
    "totalMonitors": 6,
    "up": 6,
    "down": 0,
    "paused": 0,
    "openIncidents": 0
  },
  "generatedAt": 1766738400000
}
```

### `GET /api/v1/monitors`
Returns all workspace monitors with sensitive fields redacted (no custom headers, request bodies, or heartbeat tokens).

```json
{ "monitors": [], "count": 0 }
```

### `GET /api/v1/monitors/:id`
Returns a single redacted monitor object, or `404` if not found.

### `GET /api/v1/incidents`
Returns workspace incidents. Optional query parameter:
- `status`: Filter by `OPEN`, `ACKNOWLEDGED`, or `RESOLVED`.

```bash
curl -H "Authorization: Bearer pw_live_YOUR_KEY" \
  "http://localhost:3000/api/v1/incidents?status=OPEN"
```

---

## Authenticated Console Endpoints

These routes require a valid Firebase ID token (`Authorization: Bearer <idToken>`) and are called directly by the PulseWatch web client:

| Method & Path | Purpose |
| --- | --- |
| `POST /api/probe` | Execute an SSRF-guarded HTTP, TCP, or DNS probe |
| `POST /api/webhook` | Deliver an alert payload to a validated webhook URL |
| `POST /api/push` | Send an Expo push notification to a registered mobile token |
| `POST /api/scheduler/sync` | Sync authenticated user's monitors, channels, policy, API keys, and incidents to the server worker |
| `GET /api/scheduler/results` | Fetch queued worker events (check transitions, heartbeats, escalations) |
| `GET /api/scheduler/status` | Inspect scheduler sync status for the current user |
| `POST /api/scheduler/remove` | Remove a monitor from the server worker |
| `POST /api/scheduler/clear` | Clear queued worker state for the current user |
