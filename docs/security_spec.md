# LensChoose Firestore Security Specification

## Data Invariants
1. **Identity & Role Integrity**: Users may only create their own `/users/{userId}` document with `role == "user"` (or `"admin"` only if they are already the verified bootstrapped admin or present in `/admins/{uid}`). Users cannot escalate their own role on update.
2. **Admin Master Authority**: Only verified Admins (`isAdmin()`) may create, update, or delete `/brands/{brandId}`, `/benefitImages/{benefitId}`, `/admins/{userId}`, and `/adminSettings/{settingId}`.
3. **Read Isolation (PII & Admin Settings)**: `/users/{userId}` PII is strictly restricted to the owning user or an Admin. `/adminSettings/{settingId}` is strictly restricted to Admins.
4. **Input Boundaries & Immutability**: All IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), all strings enforce bounded `.size()`, all numbers enforce non-negative domain ranges, `createdAt` and `createdBy`/`ownerId` are immutable after creation, and timestamps equal `request.time`.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Privilege Escalation on Create**: Non-admin user attempts to create `/users/{uid}` with `role: "admin"`.
2. **Privilege Escalation on Update**: Non-admin user attempts to update `/users/{uid}` changing `role` from `"user"` to `"admin"`.
3. **Self-Grant Admin**: Non-admin user attempts to write `/admins/{uid}`.
4. **Unverified Email Write**: Authenticated user with `email_verified == false` attempts to create a brand or calculation log.
5. **Email Spoof Without Verification**: User with spoofed email claim and `email_verified == false` attempts Admin write on `/brands/brand_1`.
6. **Non-Admin Brand Mutation**: Regular user attempts to update `baseCost` on `/brands/brand_1`.
7. **Non-Admin Benefit Image Delete**: Regular user attempts to delete `/benefitImages/img_1`.
8. **Shadow Field Injection**: Admin or user sends an extra undeclared field (e.g., `isSuperUser: true`) on `/brands/brand_1` or `/users/{uid}`.
9. **ID Poisoning**: Attacker attempts `create` on `/brands/` with an ID containing spaces, slashes, or `> 128` characters.
10. **PII Blanket Read**: Non-admin User A attempts `get` on `/users/userB` or unfiltered `list` on `/users`.
11. **Admin Settings Exposure**: Non-admin user attempts `get` or `list` on `/adminSettings/security`.
12. **Negative Cost / Timestamp Forgery**: Admin attempts to write `baseCost: -500` on `/brands/brand_1` or forged `createdAt` not equal to `request.time`.
