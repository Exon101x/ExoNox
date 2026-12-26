# PulseWatch Security Specification

## Data Invariants
1. Private user profile (`users/{userId}`) containing PII (`email`, `expoPushToken`) is strictly readable and writable only by the owning verified Firebase user (`uid == request.auth.uid`).
2. Monitors (`monitors/{monitorId}`), Alert Channels (`alertChannels/{channelId}`), Alert Deliveries (`alertDeliveries/{deliveryId}`), and Incidents (`incidents/{incidentId}`) are strictly owner-scoped (with verified workspace member RBAC where granted) on `get`, `list`, `create`, `update`, and `delete`.
3. Health checks (`monitors/{monitorId}/checks/{checkId}`) enforce Master Gate parent ownership lookup via `get()`.
4. Incidents cannot be created unless the referenced `monitorId` exists and belongs to `request.auth.uid`. Once an incident reaches `RESOLVED`, terminal state locking prevents reverting or mutating it.
5. Public status pages (`publicStatusPages/{slug}`) expose zero PII, zero custom headers, and zero webhook URLs. Unauthenticated users can `get` a page by exact slug and `list` its sanitized `monitors` and `incidents` subcollections only; all writes require verified owner authorization.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on Monitor Create**: `{ ownerId: "victim-uid", name: "API", url: "https://example.com", ... }` submitted by attacker UID.
2. **Shadow Field Injection on User Update**: `{ displayName: "Me", statusSlug: "acme", isAdmin: true, updatedAt: serverTimestamp() }`.
3. **Unverified Email Write**: Creating a monitor with `request.auth.token.email_verified == false`.
4. **Cross-Tenant Monitor List**: `getDocs(collection(db, "monitors"))` without `where("ownerId", "==", request.auth.uid)`.
5. **Orphaned Incident Create**: Creating an incident referencing a nonexistent or foreign `monitorId`.
6. **Terminal Incident Reopen**: Updating an incident whose `existing().status == "RESOLVED"` back to `"OPEN"`.
7. **ID Poisoning**: Creating `/monitors/<150-char-junk-id>`.
8. **Timestamp Forgery**: Creating a monitor with a client-backdated `createdAt` instead of `request.time`.
9. **SSRF/Protocol Bypass**: Creating a monitor or webhook with `url: "javascript:alert(1)"` or `"ftp://host"`.
10. **Unbounded Array Exhaustion**: Creating a monitor with `recentLatencies` length 100 (> 60 max) or `dailyHistory` length 50 (> 30 max).
11. **Public Page Hijack**: Updating `/publicStatusPages/other-team` by a non-owner authenticated user.
12. **PII Leak Read**: Reading `/users/other-uid` from an authenticated non-owner session.
