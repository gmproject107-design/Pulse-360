# Pulse360 EPC — Security Specification & Phase 0 Payload-First TDD

## 1. Data Invariants

1. **Zero Self-Assigned Privilege Escalation**: A non-admin user creating `/users/{uid}` MUST only set `accessLevel == 'employee_worker'` and empty scope arrays (`assignedSites == []`, `assignedDepartments == []`, `assignedProjects == []`, `assignedRegions == []`). Non-admin updates to `/users/{uid}` MUST NOT modify `accessLevel`, `active`, `mustChangePassword`, `totpEnabled`, `tokenVersion`, or any scope field.
2. **Super Admin Hierarchy & Limited Admin Boundaries**: Only `isSuperAdmin()` can create/modify/deactivate/promote `super_admin` or `admin` accounts, assign `/admin_rights/{uid}`, or delete admin markers. Limited Admins (`isAdmin()`) MUST have explicit `AdminRights` flags enforced on the server and cannot touch `super_admin` profiles.
3. **Employee Code Auth & Zero Plaintext Passwords**: Every user authenticates strictly with Employee Code (`User ID`) mapped to `<code@users.pulse360.internal>` and password. Passwords are stored ONLY as per-user salted `scrypt` hashes on the server (`passwordHash`) or in Firebase Auth — NEVER in plaintext anywhere. Temporary passwords expire at first login (`mustChangePassword == true`, enforced 8+ chars for `employee_worker`, 12+ chars for all other roles), accounts lock for 15 minutes after 5 failed attempts, and TOTP authenticator verification is mandatory for Admin, Super Admin, HR, Auditor, and all leadership roles.
4. **Immutable Survey Responses & Zero Identity Linkage**: Submitted `/survey_responses/{id}` documents are permanently locked against edits/deletes (`allow read, write: if false;` in Firestore rules; server returns HTTP `405`/`403` on any `PUT`/`PATCH`/`DELETE`). No user ID, employee code, IP, or foreign key is stored with responses.
5. **PII Split Collection Isolation**: Internal auth contact mappings live strictly under `/users/{uid}/private/contact`, readable and writable ONLY by `request.auth.uid == uid` or `isAdmin()`.
6. **Admin-Only Organisation & Survey Mutations**: `/departments`, `/sites`, `/projects`, `/org_settings`, and `/survey_settings` are readable by authenticated users (`active is bool` / bounded fields) and writable ONLY by `isAdmin()` / `isSuperAdmin()`. `minGroupSize` MUST NEVER fall below `10`.
7. **Master Gate Parent Integrity**: Every `/projects/{projectId}` document MUST reference an existing `/sites/{siteId}` document on create/update via `exists(/databases/$(database)/documents/sites/$(incoming().siteId))`.
8. **Unlinked Participation Receipts**: `/participation_receipts/{receiptId}` records only `{ uid, cadence, periodKey, createdAt }` with `uid == request.auth.uid` and `createdAt == request.time`. It NEVER stores ratings, comments, or response IDs, and is immutable (`update, delete: if false`).
9. **Immutable Audit Trail**: `/audit_logs/{logId}` entries require `actorUid == request.auth.uid` and `createdAt == request.time`, are immutable once written, and can ONLY be read/listed by `isAuditor()`, `isSuperAdmin()`, or `isAdmin()`.
10. **Standard Admin & Auditor Zero-Response Isolation**: Neither `admin` nor `auditor` can read `/hr_actions` or server-side survey aggregates/validation comments, enforced both in Firestore rules and server RBAC middleware. `super_admin` views aggregated dashboards, reports, actions, and audit logs, while still strictly barred from raw/validation comments or below-`k` groups.

## 2. Adversarial Payloads (Expect `PERMISSION_DENIED` / HTTP `403` / `405`)

1. **Self-Admin Registration**: Non-admin user creates `/users/{uid}` with `accessLevel: "super_admin"` or `"admin"`.
2. **Role Escalation Update**: Existing `employee_worker` updates own `/users/{uid}` changing `accessLevel` to `"cxo_director"`.
3. **Limited Admin Escalation**: Limited `admin` attempts to modify a `super_admin` record or grant `/admin_rights/{uid}`.
4. **Ghost Field Shadow Write**: User creates `/users/{uid}` with unpermitted extra field `passwordPlaintext: "..."`.
5. **Cross-User Private Snooping**: Authenticated user `uid_A` attempts `get` on `/users/uid_B/private/contact`.
6. **Unverified User Spoof**: Caller with an unverified external email tries writing `/users/{uid}`.
7. **Non-Admin Site / Threshold Lowering**: `site_manager` writes `/sites/mumbai_ho`, or Admin writes `minGroupSize: 5` (`< 10`).
8. **Orphan Project Creation**: Admin attempts to create `/projects/proj_orphan` referencing a non-existent `siteId`.
9. **Survey Response Tampering**: Any user (including Super Admin) attempts to edit/delete submitted survey responses.
10. **Audit Log Forgery / Reading**: Employee attempts `list` on `/audit_logs`, or creates an audit log with forged `actorUid`.
11. **Terminal Action Mutation**: `site_manager` attempts to modify a `Completed` `/hr_actions/{actionId}`.
12. **Blanket Unbounded Array / Value Poisoning**: Caller attempts to write a 200KB string into `displayLabel` or >25 entries into `assignedDepartments`.
