# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in ExoNox, please report it privately instead of opening a public issue:

- **Email**: `support@exonox.app`
- **Include**: Steps to reproduce, affected route/collection/component, impact assessment, and any suggested fix.

We will acknowledge reports as quickly as possible and coordinate a fix before public disclosure.

## Built-In Runtime Protections

- **Strict Tenant Isolation**: Private collections (`users`, `monitors`, `incidents`, `maintenanceWindows`, `alertChannels`, `alertDeliveries`, `auditLogs`, `apiKeys`, `subscribers`) enforce owner or verified workspace member authorization in `firestore.rules`.
- **Zero-PII Public Status Pages**: Public documents under `publicStatusPages/{slug}` omit emails, custom headers, request bodies, webhook URLs, and API keys.
- **Hashed API Keys**: External REST API keys (`pw_live_...`) are stored only as SHA-256 hashes and verified in constant time using `timingSafeHexMatch`.
- **Token-Scoped Heartbeats**: Heartbeat endpoints (`ALL /api/heartbeat/:token`) validate token shape and perform constant-time comparisons with per-IP rate limiting and abuse cooldowns.
- **SSRF & Injection Protection**: URL validation blocks disallowed schemes (`javascript:`, `ftp:`, etc.) and private/loopback/metadata network targets; SVG badges sanitize and escape all dynamic text; JSON path assertions block prototype pollution keys (`__proto__`, `constructor`, `prototype`).
- **Authenticated Internal Routes**: Server routes such as `/api/probe`, `/api/webhook`, `/api/push`, and `/api/scheduler/*` require verified Firebase ID tokens, origin & JSON content-type checks, `Cache-Control: no-store`, and rate limits.
- **Preview-Safe HTTP Security Headers & CSP**: Enforces Content Security Policy (`object-src 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP: same-origin-allow-popups`, `CORP`, and HTTPS-only `HSTS` in production.
- **Encrypted Snapshots at Rest**: When `WORKER_ENCRYPTION_KEY` is configured (`16+` chars), background worker snapshots are encrypted using AES-256-GCM (scrypt key derivation, random salt & IV, auth tag verification) and written atomically with `0600` permissions.
- **Redacted Structured Logging**: Security events are logged as single-line JSON with Bearer tokens, API keys, heartbeat tokens, push tokens, webhook URLs, and emails automatically redacted.

## Automated Repository Security

- **Dependabot** (`.github/dependabot.yml`): Weekly grouped dependency updates for npm, GitHub Actions, and Docker.
- **CodeQL** (`.github/workflows/codeql.yml`): Static analysis (`security-and-quality`) for TypeScript/JavaScript and GitHub Actions workflows.
- **Dependency Review** (`.github/workflows/dependency-review.yml`): Fails pull requests that introduce high-severity vulnerable dependencies.
- **Rules Linting & CI** (`.github/workflows/ci.yml`): Runs TypeScript checks, `eslint firestore.rules`, unit tests (including `tests/security.test.ts`), and full builds with least-privilege workflow permissions.

## GitHub Repository Checklist

When hosting on GitHub, also enable the following under **Settings → Code security**:

1. **Dependabot alerts** & **Dependabot security updates**
2. **Secret scanning** & **Push protection**
3. **Private vulnerability reporting**

For the full list of data invariants and adversarial test cases, see **[docs/security-spec.md](./docs/security-spec.md)**.
