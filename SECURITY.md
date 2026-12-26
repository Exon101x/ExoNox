# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in PulseWatch, please report it privately instead of opening a public issue:

- **Email**: `support@pulsewatch.app`
- **Include**: Steps to reproduce, affected route/collection/component, impact assessment, and any suggested fix.

We will acknowledge reports as quickly as possible and coordinate a fix before public disclosure.

## Built-In Security Guarantees

- **Strict Tenant Isolation**: Private collections (`users`, `monitors`, `incidents`, `maintenanceWindows`, `alertChannels`, `alertDeliveries`, `auditLogs`, `apiKeys`, `subscribers`) enforce owner or verified workspace member authorization in `firestore.rules`.
- **Zero-PII Public Status Pages**: Public documents under `publicStatusPages/{slug}` omit emails, custom headers, request bodies, webhook URLs, and API keys.
- **Hashed API Keys**: External REST API keys (`pw_live_...`) are stored only as SHA-256 hashes and verified in constant time using `timingSafeHexMatch`.
- **Token-Scoped Heartbeats**: Heartbeat endpoints (`ALL /api/heartbeat/:token`) validate token shape and perform constant-time comparisons with per-IP rate limiting.
- **SSRF & Injection Protection**: URL validation blocks disallowed schemes (`javascript:`, `ftp:`, etc.) and private network targets; SVG badges sanitize and escape all dynamic text; JSON path assertions block prototype pollution keys (`__proto__`, `constructor`, `prototype`).
- **Authenticated Internal Routes**: Server routes such as `/api/probe`, `/api/webhook`, `/api/push`, and `/api/scheduler/*` require verified Firebase ID tokens and rate limits.

For the full list of data invariants and adversarial test cases, see **[docs/security-spec.md](./docs/security-spec.md)**.
