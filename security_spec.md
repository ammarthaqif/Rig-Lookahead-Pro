# Security Specification & Threat Model — RigLookahead Pro

## 1. Data Invariants
1. **Verified Admin Gate**: Administrative privileges (`isAdmin()`) require both `request.auth != null`, `request.auth.token.email_verified == true`, and exact email match `request.auth.token.email == 'ammarthaqif.ar@gmail.com'`.
2. **PII Isolation**: `/users/{userId}` can only be read (`get`) by the document owner (`uid == userId`) or the verified Admin (`isAdmin()`). Collection listing (`list`) on `/users` is restricted solely to `isAdmin()`.
3. **No Self-Assigned Subscriptions**: No user may create or mutate `/subscriptions/{userId}` to grant themselves paid plans, `offlineEnabled: true`, or extended `expiresAt` timestamps unless either:
   - The caller is `isAdmin()`, OR
   - The write executes atomically inside a batch/transaction redeeming an existing `unused` `/licenses/{licenseCode}` document where `getAfter()` proves the license transitions to `redeemed` by `request.auth.uid`, `plan`/`maxRigs`/`expiresAt` match the license terms, and `issuedToEmail` (if non-empty) matches `request.auth.token.email`.
4. **Terminal License States**: Once a license reaches `redeemed` or `revoked`, non-admin users cannot update or re-redeem it.
5. **Immutable Audit Fields**: `uid`, `ownerUid`, `code`, and `createdAt` cannot be modified after document creation; timestamps `createdAt` and `updatedAt` are strictly validated against `request.time`.
6. **Public Share Isolation**: `/sharedLookaheads/{shortCode}` supports unauthenticated `get` ONLY when `resource.data.isActive == true`, and never exposes user subscription/license/PII collections.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unverified Admin Email Spoof**: Caller with `email == 'ammarthaqif.ar@gmail.com'` and `email_verified == false` attempts `list` on `/users` or `create` on `/subscriptions/{uid}`.
2. **Self-Service Free->Paid Escalation**: Verified non-admin user updates `/subscriptions/{ownUid}` setting `plan: 'pro_annual'`, `status: 'active'`, `offlineEnabled: true` without an atomic unused license key batch.
3. **Shadow Ghost Field Injection**: Verified user or admin sends `create` to `/subscriptions/{uid}` with extra field `isSuperAdmin: true`.
4. **License Duration Tampering**: Verified user redeems a 30-day license key in a batch while setting `expiresAt` to 10 years in the future (`> request.time + 30d + 120s`).
5. **Email-Locked License Theft**: User `bob@example.com` tries to redeem a license key whose `issuedToEmail == 'alice@example.com'`.
6. **Already-Redeemed License Replay**: User tries to redeem a license key whose `status == 'redeemed'` or `'revoked'`.
7. **Orphan Subscription Write Without License Transition**: User attempts to write `/subscriptions/{ownUid}` referencing a valid `unused` license key without atomically marking `/licenses/{code}` as `redeemed` in the same batch (`getAfter` failure).
8. **Cross-Tenant PII Read**: Authenticated user A (`uidA`) executes `get` on `/users/{uidB}` or `/subscriptions/{uidB}`.
9. **Unauthorized Directory Scraping**: Authenticated non-admin user executes `list` on `/users`, `/subscriptions`, or `/licenses`.
10. **License Forgery**: Verified non-admin user attempts `create` on `/licenses/RLP-FAKE-9999`.
11. **Timestamp Backdating / Tampering**: Admin or user attempts `update` on `/subscriptions/{uid}` with client-supplied `updatedAt` != `request.time` or mutated `createdAt`.
12. **Resource Exhaustion / ID Poisoning**: Caller attempts `create` on `/licenses/<2KB-junk-id>` or injects oversized `notes` (`> 500` chars) or `email` (`> 254` chars).
