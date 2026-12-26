# Project Metadata, Descriptions & Tags

Ready-to-paste details for GitHub repository settings, directories, package registries, and social launch posts.

## GitHub Repository "About" Section

- **Name**: `PulseWatch`
- **Short Description** (130 chars):
  > Calm API uptime monitoring with two-strike anti-flapping, p50/p95/p99 latency tracking, heartbeat check-ins, and public status pages.
- **Website**: Set to your deployed `PUBLIC_SITE_URL` (e.g. `https://status.yourdomain.com`)
- **Social Preview Image**: Upload `public/brand/pulsewatch-repo-banner.jpg`

## GitHub Topics / Tags

Paste directly into **Repository → Settings → About → Topics**:

```text
uptime-monitoring, status-page, api-monitoring, incident-management, cron-monitoring, heartbeat, latency-tracking, webhooks, ssl-monitoring, observability, developer-tools, react, typescript, express, tailwindcss, firebase, firestore
```

### Apply via GitHub CLI or Workflow

Once pushed to GitHub, run the manual **`Sync GitHub About & Topics`** workflow (`.github/workflows/sync-repo-about.yml`, with a `REPO_ADMIN_TOKEN` secret granting repo administration access) or apply directly via `gh`:

```bash
gh repo edit \
  --description "Calm API uptime monitoring with two-strike anti-flapping, p50/p95/p99 latency tracking, heartbeat check-ins, and public status pages." \
  --add-topic "uptime-monitoring,status-page,api-monitoring,incident-management,cron-monitoring,heartbeat,latency-tracking,webhooks,ssl-monitoring,observability,developer-tools,react,typescript,express,tailwindcss,firebase,firestore"
```

Repository defaults are also tracked in `.github/settings.yml`.

## Descriptions by Length

### One-Liner (Tagline)
> Calm API uptime monitoring & public status pages with zero false alarms.

### Short (≤ 160 chars — SEO & Meta Description)
> Open developer API uptime monitoring with two-strike anti-flapping, p50/p95/p99 latency tracking, webhook alerts, and public status pages.

### Medium (Launch Post / Directory Listing)
> PulseWatch is a developer-friendly uptime monitoring console and public status page studio. Watch HTTP, TCP, DNS, and cron heartbeat endpoints, assert JSON response paths, track p50/p95/p99 latency and SSL expiration, suppress noise with two-strike anti-flapping and quiet hours, escalate real outages via Slack/Discord/Telegram/push, and share branded status pages with live SVG badges.

### Long (Press / README Summary)
> PulseWatch combines continuous server-side health checks with a calm, distraction-free workspace. Built on React 19, TypeScript, Tailwind CSS, Express, and Firebase Firestore, it supports multi-protocol probes (HTTP/HTTPS, TCP, DNS, and live heartbeat check-ins), prototype-safe JSON path assertions, slow-latency failure triggers, multi-step incident escalation with timezone-aware quiet hours, shared workspaces with role-based access control, a read-only REST API authenticated with SHA-256 hashed keys, and customizable embeddable status badges.

## Key Capabilities & Categories

- **Primary Category**: Developer Tools / Observability / Site Reliability
- **Secondary Categories**: API Monitoring, Incident Response, Status Pages, DevOps
- **License**: MIT
- **Primary Languages**: TypeScript, CSS, HTML
- **Runtime**: Node.js `>= 20.0.0`
- **Brand Assets**: Located in `public/brand/` and previewable at `/brand`
