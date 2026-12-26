# Changelog

All notable changes to PulseWatch are documented in this file.

## [Unreleased]

### Added
- **Brand Kit & Repo Banner (`/brand`)**: Vector SVG and raster JPG logos (dark/light horizontal lockups, app icons, light/dark monochrome marks, SVG favicon, and GitHub repo/social banner), wired into `index.html` favicon and OpenGraph/Twitter meta tags.
- **Repository Documentation & Structure**: Added `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`, GitHub issue/PR templates, and organized technical guides inside `docs/`.
- **Live Heartbeat / Cron Check-In Endpoint**: `ALL /api/heartbeat/:token` with grace period tracking, auto-recovery, and test ping controls in monitor details.
- **External REST API v1**: `GET /api/v1/status`, `/api/v1/monitors`, `/api/v1/monitors/:id`, and `/api/v1/incidents` authenticated with SHA-256 hashed `pw_live_...` API keys (`Authorization: Bearer` or `X-API-Key`).
- **Command Palette & Keyboard Shortcuts**: Global `⌘K` / `Ctrl+K` palette with quick navigation chords (`G` + `O/M/I/S/C/A/T`), `N` to add a monitor, and `?` shortcuts overlay.
- **Escalation Policies & Quiet Hours**: Configurable `alertPolicy` on user profiles for delayed escalation channels and timezone-aware quiet hours.
- **Shared Workspaces & RBAC**: Email-based `workspaceInvites` and `workspaceMembers` with workspace switcher, pending invite banner, active member management, and case-insensitive email security rules.
- **JSON Path Assertions & Slow-Latency Alerts**: Prototype-safe JSON path assertion evaluator and optional `failOnSlowLatency` monitor trigger.
- **Customizable SVG Status Badge Generator**: Live `/api/badge` endpoint and snippet builder inside Status Studio supporting styles, themes, metrics, accent colors, and status dots.

### Changed
- **Refined Light Mode**: Polished `.console-theme-light` contrast, surfaces, and borders alongside the dark obsidian theme.
- **Firestore Query Resilience**: Simplified invite and membership subscriptions to single-field `where` queries with client-side filtering/sorting to avoid blocking on composite index builds.
- **Status Studio Subscribers**: Added transparent notice that automated email notifications are not yet configured, paired with one-click CSV subscriber export.
- **Docs & Security Spec Organization**: Moved `security_spec.md` into `docs/security-spec.md`.
