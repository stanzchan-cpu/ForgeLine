# ForgeLine ERP Security Specification

## 1. Data Invariants
1. **Strict RBAC Source of Truth**: Roles and per-user `masterPermissions` are stored exclusively in `/users/{userId}` and admin privileges verified via `/admins/{userId}` or the verified bootstrap administrator email (`stanzchan@gmail.com` with `email_verified == true`). Client-submitted roles and permissions are locked on registration (`role == 'viewer'`, `department == 'General'`, all `masterPermissions` flags `false`).
2. **Per-User Master Data Authorization**: Mutations on the 7 static master registries (`/customers`, `/vendors`, `/boms`, `/workCenters`, `/shifts`, `/inventory`, `/financeTerms`) require either Admin privileges or the matching explicit per-user toggle inside `/users/{uid}.masterPermissions`:
   - `customers` -> `/customers`
   - `vendors` -> `/vendors` and `/materialPrices` (raw material sourcing quotes & purchase prices)
   - `boms` -> `/boms`
   - `workCenters` -> `/workCenters`
   - `shifts` -> `/shifts`
   - `inventory` -> `/inventory` (Purchasing Head limited to GRN quantity/status and unitCost sync; authorized `vendors` editors limited to `unitCost` sync)
   - `financeTerms` -> `/financeTerms`
   Legacy user profiles created before `masterPermissions` existed fall back to their department head role check until migrated by an Admin.
3. **Immutable Audit Trail (`/auditLogs/{logId}`)**: Every master data create, update, delete, approval/rejection, and permission change writes an append-only audit log entry containing `beforeData`, `afterData`, `changedFields`, `actorUid`, `actorName`, and `actorRole` (no email PII). `allow update, delete: if false`. Reads are restricted to Admins and users holding at least one master permission.
4. **Customer & Vendor Approval Workflow**: Non-admin editors can only create `/customers` and `/vendors` with `approvalStatus == 'Pending Approval'`. Only Admins may transition `approvalStatus` to `'Approved'` or `'Rejected'` or alter `approvedBy`.
5. **Order-to-Cash Cross-Department Handoffs**: Downstream departments advance only allowlisted fields via `affectedKeys().hasOnly(...)`. Terminal states (`Paid`, `Cancelled`, `Closed`, `Delivered`, `Completed`) are locked from non-admin modification.
6. **PII Isolation**: User email addresses inside `/users/{userId}` are readable strictly by the owning user or an Admin. Only Admins may `list` `/users`.
7. **Strict Keys, Types & Timestamps**: Every document creation enforces `hasAll` + `hasOnly`, string size bounds matching `firebase-blueprint.json`, `ownerId == request.auth.uid`, and server `request.time` for `createdAt` / `updatedAt`. Multi-level `/boms` enforce `itemType` allowlists and bounded `components` (max 50) and `routingOperations` (max 30) arrays with map shape checks.

## 2. Adversarial Test Matrix ("Dirty Dozen")
1. Self-escalation on registration: Creating `/users/{uid}` with `role: 'admin'` or `masterPermissions.customers: true` -> `PERMISSION_DENIED`.
2. Self-escalation on update: Updating own `/users/{uid}` to change `role` or toggle `masterPermissions` -> `PERMISSION_DENIED`.
3. Cross-department master data overwrite: Authorized `customers` editor attempting to create/edit `/vendors/{id}` -> `PERMISSION_DENIED`.
4. Approval bypass on create: Non-admin creating `/customers/{id}` with `approvalStatus: 'Approved'` -> `PERMISSION_DENIED`.
5. Approval bypass on update: Non-admin modifying `approvalStatus` or `approvedBy` on `/vendors/{id}` -> `PERMISSION_DENIED`.
6. Audit log tampering: Any user (including Admin) attempting to `update` or `delete` `/auditLogs/{id}` -> `PERMISSION_DENIED`.
7. Ghost shadow field injection: Creating `/customers/{id}` with extra field `isApproved: true` -> `PERMISSION_DENIED`.
8. Identity spoofing: Creating `/salesOrders/{id}` with `ownerId: 'other-user-uid'` -> `PERMISSION_DENIED`.
9. Unverified email spoof: Token matching `stanzchan@gmail.com` with `email_verified: false` -> `PERMISSION_DENIED`.
10. Resource poisoning ID: Creating `/boms/{200-char-invalid-id}` -> `PERMISSION_DENIED`.
11. Type/size poisoning: Setting `companyName` to a 500-char string or `creditLimit: 'unlimited'` -> `PERMISSION_DENIED`.
12. Terminal state bypass: Non-admin updating an `/invoices/{id}` whose existing status is `Paid` -> `PERMISSION_DENIED`.
13. PII scraping: Non-admin running `list` on `/users` -> `PERMISSION_DENIED`.
14. Timestamp forgery: Creating `/workOrders/{id}` or `/auditLogs/{id}` with client-side timestamp instead of `request.time` -> `PERMISSION_DENIED`.
15. Unauthorized deletion: `production_head` attempting to delete `/salesOrders/{id}` -> `PERMISSION_DENIED`.
