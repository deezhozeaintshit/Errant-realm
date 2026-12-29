# Errant Realm — Firestore Security Specification (Phase 0)

## 1. Data Invariants

1. **Strict Ownership & Identity Binding**: Every document under `/users/{userId}` and its subcollections (`private`, `quests`, `inventory`) MUST have `ownerId == request.auth.uid` and `userId == request.auth.uid`, with `request.auth.token.email_verified == true` for all writes.
2. **PII Isolation (Split Collection)**: User email addresses are stored exclusively in `/users/{userId}/private/contact`, never in `/users/{userId}`. Only the verified owner can read or write it; `allow list` is denied on both `/users` and `/users/{userId}/private`.
3. **Master Gate (Relational Sync)**: Every write to `/users/{userId}/quests/{questId}` and `/users/{userId}/inventory/{itemId}` requires `exists(/databases/$(database)/documents/users/$(userId))`.
4. **Immutable Fields & Temporal Integrity**: `ownerId`, `createdAt`, `questId`, and `itemId` cannot be altered after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Terminal State Locking**: Once a quest's `status` transitions to `'completed'`, no client update can revert or modify it.
6. **Zero Shadow Fields / Strict Bounds**: Every create enforces `keys().hasAll(...) && keys().hasOnly(...)`; every update enforces `isValid[Entity](incoming())` AND `affectedKeys().hasOnly(...)`. Every string has an explicit `.size()` bound; every ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars).
7. **Secure List Queries**: `allow list` on `quests` and `inventory` evaluates `resource.data.ownerId == request.auth.uid` directly (never trusting client filters).
8. **Connection Probe**: `test/connection` stays denied by default catch-all (permission denied confirms Firestore is reachable and enforcing rules).

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Target Path | Attack Payload / Scenario | Expected Result |
|---|-------------|---------------------------|-----------------|
| 1 | `/users/alice` | **Identity Spoofing**: Bob (`uid: bob`) creates `/users/alice` with `ownerId: 'alice'`. | `PERMISSION_DENIED` |
| 2 | `/users/alice` | **Owner Field Tamper**: Alice updates `ownerId: 'bob'`. | `PERMISSION_DENIED` |
| 3 | `/users/alice` | **Shadow Field Injection**: Alice creates profile with extra field `isAdmin: true`. | `PERMISSION_DENIED` |
| 4 | `/users/alice` | **Timestamp Forgery**: Alice creates profile with client timestamp `createdAt: "2020-01-01T00:00:00Z"`. | `PERMISSION_DENIED` |
| 5 | `/users/alice` | **Value Poisoning**: Alice updates `xp: "999999999"` (string) or `level: 50000` (out of range). | `PERMISSION_DENIED` |
| 6 | `/users/alice` | **Unverified Email Write**: Alice writes profile with `token.email_verified: false`. | `PERMISSION_DENIED` |
| 7 | `/users/alice/private/contact` | **Cross-User PII Leak**: Bob reads `/users/alice/private/contact`. | `PERMISSION_DENIED` |
| 8 | `/users/alice/private/contact` | **Invalid Doc ID Poisoning**: Alice writes `/users/alice/private/bad$id` with 1.5KB junk string. | `PERMISSION_DENIED` |
| 9 | `/users/alice/quests/q1` | **Orphaned Subcollection Write**: Alice creates quest before `/users/alice` profile doc exists. | `PERMISSION_DENIED` |
| 10 | `/users/alice/quests/q1` | **Terminal State Revert**: Alice updates quest with existing `status: 'completed'` back to `status: 'accepted'`. | `PERMISSION_DENIED` |
| 11 | `/users/alice/quests` | **Unscoped List Scrape**: Bob lists `/users/alice/quests` or queries without `where('ownerId', '==', 'bob')`. | `PERMISSION_DENIED` |
| 12 | `/users/alice/inventory/item1` | **Bad Rarity / Color Injection**: Alice creates loot with `rarity: 'MythicGod'`, `color: 'javascript:alert(1)'`. | `PERMISSION_DENIED` |

## 3. Automated Validation

- Static rules linting runs via `npx eslint DRAFT_firestore.rules` (then `firestore.rules`) using `@firebase/eslint-plugin-security-rules`.
- Unit rule-spec contract checks live in `src/services/firestoreValidation.test.ts` validating that outgoing client payloads obey every blueprint constraint and rejecting all Dirty Dozen payloads before hitting Firestore.
