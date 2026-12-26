# Contributing to PulseWatch

Thank you for helping improve PulseWatch. Follow this guide to keep changes small, safe, and consistent with the codebase.

## Development Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and populate required runtime values.
3. Start the combined Express + Vite dev server on port `3000`:
   ```bash
   npm run dev
   ```

See [docs/getting-started.md](./docs/getting-started.md) for Firebase and environment details.

## Conventions

- **TypeScript everywhere**: Keep types in `src/types/pulsewatch.ts` and shared pure helpers in `src/lib/`.
- **Styling**: Use Tailwind CSS utilities (`@import "tailwindcss";` in `src/index.css`). Avoid inline styles or separate CSS files.
- **Security first**:
  - Never commit secrets, API keys, or service account files.
  - Validate untrusted URLs and webhook destinations via `src/lib/url-safety.ts` and server-side checks.
  - Keep all `<img>` tags with `referrerPolicy="no-referrer"`.
  - Use prototype-safe JSON path checks (`src/lib/json-assert.ts`).
- **Firestore queries & rules**:
  - Never rely on unbounded collection reads or client-only access checks.
  - If you change `firestore.rules`, run `npx eslint firestore.rules` and update [docs/database-and-rules.md](./docs/database-and-rules.md) and [docs/security-spec.md](./docs/security-spec.md).
- **Documentation**: Update the matching guide in `docs/` and add an entry under `[Unreleased]` in `CHANGELOG.md` for user-facing changes.

## Before Opening a Pull Request

Run all checks locally:

```bash
npm run lint
npm run build
npx tsx tests/badge.test.ts
npx tsx tests/metrics.test.ts
npx tsx tests/features.test.ts
npx eslint firestore.rules
```

Make sure your PR description explains what changed, why, and how it was verified.
