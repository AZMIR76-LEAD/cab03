# FG DRIVO Security Operations, Backup & Incident Response Runbook

> **Verification Notice:** Railway automated volume backups (`DAILY` / `WEEKLY` / `MONTHLY`) require upgrading `ASHFAR's Projects` to the **Railway Pro** plan. Because the current workspace is not on Pro, `Postgres` shows **0 scheduled Railway volume backups**. Enable Pro backups or run the encrypted off-project backup workflow below on a private operator host.

---

## 1. PostgreSQL Backup & Restore Verification Procedure

### Option A — Railway Pro Automated Volume Backups
1. Upgrade the workspace to Railway Pro and enable a `DAILY` schedule on `Postgres`.
2. Verify restore quarterly by restoring a snapshot into a temporary isolated Railway Postgres service and checking row counts.

### Option B — Off-Project Encrypted Logical Backup & Restore Verify (Works Without Local `pg_dump`)
Run from a restricted private environment inside your VPC / secure operator host with `DATABASE_URL` and `BACKUP_PASSPHRASE` (>= 16 chars) set:

```bash
npm run db:backup -- /secure/restricted/fgdrivo-backup-$(date +%F).fgbackup
RESTORE_TEST_DATABASE_URL="postgres://..." npm run db:restore-verify -- /secure/restricted/fgdrivo-backup-$(date +%F).fgbackup
```

- Store `.fgbackup` files strictly outside the Railway project and Git (e.g., restricted KMS-encrypted S3 / GCS / private encrypted volume with `chmod 600`), never inside this repository.
- Also works with standard `pg_dump` / `pg_restore` across all tables:
  `users`, `drivers`, `driver_registrations`, `rides`, `transactions`, `device_tokens`, `ride_messages`, `sos_alerts`, `revoked_tokens`, `audit_logs`, `support_tickets`, `saved_places`, `emergency_contacts`.

---

## 2. Incident Response & Zero-Downtime Key Rotation

### A. Secret Rotation (`JWT_SECRET`, `ADMIN_TOKEN_SECRET`, `ADMIN_PASSCODE`, `DATA_ENCRYPTION_KEY`)
1. **Token Signing Secrets (`JWT_SECRET`, `ADMIN_TOKEN_SECRET`)**:
   - Generate new 32-byte random hex secrets (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - Update Railway Variables and redeploy. Rotating `JWT_SECRET` / `ADMIN_TOKEN_SECRET` immediately invalidates all active Customer, Driver, and Admin tokens across the fleet.
2. **Admin Passcode (`ADMIN_PASSCODE`)**:
   - Rotate immediately in Railway Variables (minimum 12+ random chars).
3. **Zero-Downtime KYC Encryption Key Rotation (`DATA_ENCRYPTION_KEY`)**:
   1. Keep your old value in `DATA_ENCRYPTION_PREVIOUS_KEYS=<OLD_KEY>` (comma-separated supported) and set `DATA_ENCRYPTION_KEY=<NEW_KEY>` in Railway Variables.
   2. Deploy: `decryptSensitive()` automatically decrypts existing records using `DATA_ENCRYPTION_PREVIOUS_KEYS` while new writes encrypt under `<NEW_KEY>`.
   3. Run `npm run db:rotate-keys` against `DATABASE_URL` to re-encrypt all existing `driver_registrations` fields (`id.aad`, `id.pan`, `aad.no`, `dl.num`, `dl.no`, `bank.acc`, `bank.upi`) under `<NEW_KEY>`.
   4. Remove `DATA_ENCRYPTION_PREVIOUS_KEYS` after confirming all rows rotated cleanly.

---

## 3. PostgreSQL Access Controls & TLS Hardening
- **Network Isolation:** Verified `Postgres` in Railway (`fg-drivo-platform`) has **no public TCP proxy** enabled; traffic travels over Railway's private network.
- **TLS:** Production refuses `sslmode=disable` on non-local hosts; set `PG_SSL_CA` and `PG_STRICT_SSL=true` to enforce certificate verification when connecting across external networks.
- **Least-Privilege Application Role:** Run SQL migrations/DDL with an admin credential, and configure the runtime `DATABASE_URL` with a scoped role (`fgdrivo_app`) granted only `SELECT, INSERT, UPDATE, DELETE` on application tables (no `SUPERUSER`, `CREATEDB`, or `CREATEROLE`).

### B. Forced Logout & Account Compromise
1. **Single Session Revocation**: Call `POST /api/auth/logout`, `POST /api/driver/auth/logout`, or `POST /api/admin/logout` with the bearer token to persist `jti` into PostgreSQL `revoked_tokens`.
2. **Compromised Driver Partner**: Use Fleet Admin (`/admin`) or `POST /api/admin/drivers/:phone/decision` (`{ status: 'suspended', note: '...' }`) to kick the partner offline immediately and record an `ADMIN_KYC_DECISION` row in `audit_logs`.
3. **Mass Fleet Force-Logout**: Rotate `JWT_SECRET` / `ADMIN_TOKEN_SECRET` in Railway Variables and trigger service restart/redeploy.

### C. Database Recovery & Forensic Review
1. Inspect `audit_logs` (`GET /api/admin/audit-logs`) filtered by `correlation_id`, `actor_id`, and `created_at`.
2. Snapshot current database state (`pg_dump`) for forensics before modifying production rows.
3. Restore clean backup into a replacement Postgres instance and switch `DATABASE_URL`.
