# FG DRIVO Security Operations, Backup & Incident Response Runbook

> **Verification Notice:** Automated scheduled backups and off-site snapshots are **not verified active** on the current Railway project unless enabled in Railway's Postgres Pro plan / scheduled backup cron. Do not assume managed backups exist until verified in the Railway Dashboard (**Postgres -> Backups**).

---

## 1. PostgreSQL Backup & Restore Verification Procedure

### Manual / Scheduled Logical Backup (`pg_dump`)
Run from a secure operator shell or scheduled backup runner with `DATABASE_URL` set (never commit dumps to Git):

```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f "fgdrivo-$(date +%F-%H%M).dump"
```

Encrypt backups before uploading to off-site object storage (e.g., S3 / R2 / GCS with KMS encryption):

```bash
openssl enc -aes-256-cbc -pbkdf2 -salt -in fgdrivo-backup.dump -out fgdrivo-backup.dump.enc -pass env:BACKUP_PASSPHRASE
shred -u fgdrivo-backup.dump
```

### Restore Drill Procedure (Verify Quarterly)
1. Provision a fresh temporary PostgreSQL database (`RESTORE_TEST_DATABASE_URL`).
2. Decrypt backup artifact:
   `openssl enc -d -aes-256-cbc -pbkdf2 -in fgdrivo-backup.dump.enc -out restore.dump -pass env:BACKUP_PASSPHRASE`
3. Restore schema and rows:
   `pg_restore --clean --if-exists --no-owner --no-acl -d "$RESTORE_TEST_DATABASE_URL" restore.dump`
4. Verify table row counts (`users`, `drivers`, `driver_registrations`, `rides`, `transactions`, `device_tokens`, `ride_messages`, `sos_alerts`, `revoked_tokens`, `audit_logs`).
5. Delete temporary database and wipe `restore.dump`.

---

## 2. Incident Response Playbook

### A. Secret Rotation (`JWT_SECRET`, `ADMIN_TOKEN_SECRET`, `ADMIN_PASSCODE`, `DATA_ENCRYPTION_KEY`)
1. **Token Signing Secrets (`JWT_SECRET`, `ADMIN_TOKEN_SECRET`)**:
   - Generate new 32-byte random hex secrets (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - Update Railway Variables and redeploy. Rotating `JWT_SECRET` / `ADMIN_TOKEN_SECRET` immediately invalidates all active Customer, Driver, and Admin tokens across the fleet.
2. **Admin Passcode (`ADMIN_PASSCODE`)**:
   - Rotate immediately in Railway Variables (minimum 12+ random chars).
3. **KYC Encryption Key (`DATA_ENCRYPTION_KEY`)**:
   - Keep old key temporarily only during an offline migration script that decrypts `driver_registrations.details` fields (`id.aad`, `id.pan`, `dl.num`, `bank.acc`, `bank.upi`) with the old key and re-encrypts with the new key, then remove the old key.

### B. Forced Logout & Account Compromise
1. **Single Session Revocation**: Call `POST /api/auth/logout`, `POST /api/driver/auth/logout`, or `POST /api/admin/logout` with the bearer token to persist `jti` into PostgreSQL `revoked_tokens`.
2. **Compromised Driver Partner**: Use Fleet Admin (`/admin`) or `POST /api/admin/drivers/:phone/decision` (`{ status: 'suspended', note: '...' }`) to kick the partner offline immediately and record an `ADMIN_KYC_DECISION` row in `audit_logs`.
3. **Mass Fleet Force-Logout**: Rotate `JWT_SECRET` / `ADMIN_TOKEN_SECRET` in Railway Variables and trigger service restart/redeploy.

### C. Database Recovery & Forensic Review
1. Inspect `audit_logs` (`GET /api/admin/audit-logs`) filtered by `correlation_id`, `actor_id`, and `created_at`.
2. Snapshot current database state (`pg_dump`) for forensics before modifying production rows.
3. Restore clean backup into a replacement Postgres instance and switch `DATABASE_URL`.
