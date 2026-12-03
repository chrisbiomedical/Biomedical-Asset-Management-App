# BioTrack CMMS — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default-Deny Baseline**: Every unspecified document path is rejected (`match /{document=**} { allow read, write: if false; }`).
2. **Verified Identity**: All clinical reads and writes require a Firebase Auth session with `request.auth.token.email_verified == true`.
3. **PII Isolation**: User email addresses reside exclusively in `/users/{userId}`, readable only by the account owner or an `Administrator`. Shared staff dropdowns and engineer rosters read non-PII `/staffProfiles/{profileId}`.
4. **Privilege Escalation Prevention**: Non-admin users creating their `/users/{userId}` document are strictly constrained to `role == 'Department User'` and `active == true`, and cannot mutate `role` or `active` on update.
5. **Relational Integrity**: Every child work order, breakdown ticket, calibration record, service contract, part order, OEM call log, and activity log entry must reference an existing `/assets/{assetId}` document on creation.
6. **Immutable Provenance & Server Timestamps**: `createdByUid`, `id`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
7. **Terminal State Locking**: Completed PMs (`status == 'Completed'`), resolved breakdown tickets (`status == 'Resolved'`), and finalized part orders (`status in ['Delivered', 'Cancelled']`) cannot be mutated by non-admins.
8. **Strict Key & Size Bounds**: Every `create` verifies exact `hasAll` + `hasOnly` schema keys; every `update` constrains `affectedKeys().hasOnly(...)` per actor tier; every string has explicit `.size()` limits; arrays (`checklist`) are bounded by `.size() <= 30`.

## 2. "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection**: Creating an asset with an extra `"isApproved": true` shadow key -> rejected by `hasOnly(...)`.
2. **Self-Privilege Escalation**: Non-admin self-registering `/users/{uid}` with `"role": "Administrator"` -> rejected by `role == 'Department User'` gate.
3. **Unverified Email Spoofing**: Request claiming admin email with `email_verified: false` -> rejected by `isVerifiedUser()`.
4. **UID Forgery on Create**: Creating a breakdown ticket with `"createdByUid": "other-uid"` -> rejected by `incoming().createdByUid == request.auth.uid`.
5. **Client Timestamp Tampering**: Submitting `"createdAt": "2020-01-01T00:00:00Z"` instead of `request.time` -> rejected by `hasValidTimestampsOnCreate`.
6. **ID Poisoning**: Writing to `/assets/abc$invalid!1500chars...` -> rejected by `isValidId()`.
7. **Value Poisoning (1MB String)**: Updating asset `notes` with a 5,000-character payload -> rejected by `isBoundedString(data.notes, 0, 1000)`.
8. **Orphaned Breakdown Record**: Creating `/breakdowns/bd-999` pointing to non-existent `assetId: "missing-asset"` -> rejected by `exists(/databases/$(database)/documents/assets/$(incoming().assetId))`.
9. **Terminal State Tampering**: Engineer editing `downtimeHours` on an already `Resolved` breakdown ticket -> rejected by terminal state lock.
10. **PII Cross-Read**: Engineer attempting `get(/users/{otherUid})` or `list(/users)` -> rejected by `isOwner(userId) || isAdmin()`.
11. **Tier Violation (Unauthorized Reassignment)**: Department User or Engineer attempting to reassign `assignedEngineer` on `/assets/{assetId}` -> rejected by tiered `affectedKeys().hasOnly(...)` + equality check.
12. **Unbounded Checklist Array**: Creating `/pms/{pmId}` with 35 checklist entries or malformed scalar entry -> rejected by Total Array Guarding (`data.checklist.size() <= 30` and `data.checklist[0] is map`).
