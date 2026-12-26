# Database & Security Rules

PulseWatch uses Cloud Firestore for persistent workspace state, public status projections, and multi-user RBAC.

## Named Database

All environments connect to the named Firestore database specified in `firebase-applet-config.json`:

- **Database ID**: `ai-studio-f83ae222-f5de-4d20-be08-59c9fb18d863` (do not target `(default)`).
- Schema blueprint: [`firebase-blueprint.json`](../firebase-blueprint.json)
- Rules: [`firestore.rules`](../firestore.rules)
- Composite indexes: [`firestore.indexes.json`](../firestore.indexes.json)

## Collections Overview

| Collection Path | Access Model | Purpose |
| --- | --- | --- |
| `users/{userId}` | Owner-only (verified email) | Profile, status slug, branding, push token, and `alertPolicy` |
| `monitors/{monitorId}` | Owner & workspace members | HTTP/TCP/DNS/Heartbeat monitor definitions and bounded ring buffers |
| `monitors/{monitorId}/checks/{checkId}` | Parent-checked owner scope | Individual historical check log entries |
| `incidents/{incidentId}` | Owner & workspace members | Outages with timeline updates, postmortems, and terminal `RESOLVED` lock |
| `maintenanceWindows/{id}` | Owner & workspace members | Scheduled maintenance windows (one-off, weekly, monthly) |
| `alertChannels/{channelId}` | Owner & workspace members | Slack, Discord, Telegram, and generic webhook endpoints |
| `alertDeliveries/{deliveryId}` | Owner & workspace members | Delivery audit log (sent, failed, preview) |
| `auditLogs/{logId}` | Owner & workspace members | Immutable workspace activity trail |
| `apiKeys/{keyId}` | Owner-only | External REST API key metadata (`prefix`, SHA-256 `keyHash`, `lastUsedAt`) |
| `workspaceInvites/{inviteId}` | Owner + invited email (`.lower()`) | Pending, accepted, or revoked teammate invites |
| `workspaceMembers/{memberId}` | Owner + member UID (`{ownerId}_{memberUid}`) | Active shared workspace memberships and roles |
| `subscribers/{subscriberId}` | Owner manage / public create | Status page email subscriber list (exportable via CSV) |
| `publicStatusPages/{slug}` | Public `get` / owner write | Zero-PII public status page metadata |
| `publicStatusPages/{slug}/monitors/{id}` | Public `list` / owner write | Sanitized public monitor summaries |
| `publicStatusPages/{slug}/incidents/{id}` | Public `list` / owner write | Sanitized public incident summaries |

## Query & Index Strategy

- Composite indexes for sorted owner-scoped queries are declared in `firestore.indexes.json`.
- Real-time invite and membership listeners in `src/lib/workspace-api.ts` intentionally use single-field `where` queries with client-side filtering and sorting so they remain reliable even before newly added composite indexes finish building.
- Email matching in `firestore.rules` for `workspaceInvites` and `workspaceMembers` compares `.lower()` values for case-insensitive safety.

## Linting & Validating Rules

Always lint security rules after any modification:

```bash
npx eslint firestore.rules
```

See [Security Specification](./security-spec.md) for the complete list of data invariants and adversarial test scenarios.
