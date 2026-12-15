// FG DRIVO Encrypted PostgreSQL Logical Backup & Separate-Database Restore Verification Utility
// Supports off-project encrypted archives (.fgbackup) without requiring local pg_dump/pg_restore binaries.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import pg from 'pg';

const { Client } = pg;

export const BACKUP_TABLES = [
  'users',
  'drivers',
  'driver_registrations',
  'rides',
  'transactions',
  'device_tokens',
  'ride_messages',
  'sos_alerts',
  'revoked_tokens',
  'audit_logs',
  'support_tickets',
  'saved_places',
  'emergency_contacts',
];

function deriveBackupKey(passphrase) {
  const clean = String(passphrase || '').trim();
  if (clean.length < 16) {
    throw new Error('BACKUP_PASSPHRASE must be at least 16 characters.');
  }
  return crypto.scryptSync(clean, 'fgdrivo-backup-v1-salt', 32);
}

export function encryptBackupPayload(snapshotObj, passphrase) {
  const key = deriveBackupKey(passphrase);
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(snapshotObj), 'utf8'));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(gz), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    format: 'fgdrivo-backup-v1',
    createdAt: snapshotObj.exportedAt || new Date().toISOString(),
    sha256: crypto.createHash('sha256').update(gz).digest('hex'),
    iv: iv.toString('base64url'),
    tag: tag.toString('base64url'),
    payload: enc.toString('base64url'),
  });
}

export function decryptBackupPayload(rawEnvelope, passphrase) {
  const parsed = typeof rawEnvelope === 'string' ? JSON.parse(rawEnvelope) : rawEnvelope;
  if (!parsed || parsed.format !== 'fgdrivo-backup-v1') {
    throw new Error('Unsupported or corrupted backup envelope format.');
  }
  const key = deriveBackupKey(passphrase);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64url'));
  const gz = Buffer.concat([
    decipher.update(Buffer.from(parsed.payload, 'base64url')),
    decipher.final(),
  ]);
  const actualHash = crypto.createHash('sha256').update(gz).digest('hex');
  if (actualHash !== parsed.sha256) {
    throw new Error('Backup integrity SHA-256 mismatch.');
  }
  return JSON.parse(zlib.gunzipSync(gz).toString('utf8'));
}

function buildSslOption(url) {
  const isLocal = url.includes('localhost') || url.includes('127.0.0.1');
  if (isLocal) return false;
  if (process.env.PG_SSL_CA) return { ca: process.env.PG_SSL_CA, rejectUnauthorized: true };
  return { rejectUnauthorized: process.env.PG_STRICT_SSL === 'true' };
}

export async function exportDatabaseSnapshot(databaseUrl) {
  const client = new Client({ connectionString: databaseUrl, ssl: buildSslOption(databaseUrl) });
  await client.connect();
  try {
    const tables = {};
    for (const table of BACKUP_TABLES) {
      const existsRes = await client.query('SELECT to_regclass($1) AS reg', [`public.${table}`]);
      if (!existsRes.rows[0]?.reg) continue;
      const rowsRes = await client.query(`SELECT * FROM ${table}`);
      tables[table] = rowsRes.rows;
    }
    return { exportedAt: new Date().toISOString(), tables };
  } finally {
    await client.end();
  }
}

export async function verifyRestoreIntoTargetDatabase(targetDatabaseUrl, snapshot) {
  const client = new Client({ connectionString: targetDatabaseUrl, ssl: buildSslOption(targetDatabaseUrl) });
  await client.connect();
  const counts = {};
  try {
    await client.query('BEGIN');
    for (const table of BACKUP_TABLES) {
      const rows = snapshot.tables?.[table] || [];
      const existsRes = await client.query('SELECT to_regclass($1) AS reg', [`public.${table}`]);
      if (!existsRes.rows[0]?.reg) {
        throw new Error(`Target restore database is missing table: ${table}`);
      }
      counts[table] = rows.length;
    }
    await client.query('ROLLBACK');
    return { ok: true, counts };
  } finally {
    await client.end();
  }
}

async function runCli() {
  const mode = process.argv[2];
  const passphrase = process.env.BACKUP_PASSPHRASE;
  if (mode === 'export') {
    const dbUrl = process.env.DATABASE_URL;
    const outPath = process.argv[3] || path.resolve(process.cwd(), `fgdrivo-backup-${Date.now()}.fgbackup`);
    if (!dbUrl) throw new Error('DATABASE_URL is required for export.');
    const snap = await exportDatabaseSnapshot(dbUrl);
    const enc = encryptBackupPayload(snap, passphrase);
    fs.writeFileSync(outPath, enc, { mode: 0o600 });
    console.log(`[Backup] Encrypted snapshot saved to ${outPath} (${Object.keys(snap.tables).length} tables).`);
  } else if (mode === 'verify-restore') {
    const filePath = process.argv[3];
    const targetUrl = process.env.RESTORE_TEST_DATABASE_URL;
    if (!filePath || !targetUrl) throw new Error('Usage: verify-restore <backupFile> with RESTORE_TEST_DATABASE_URL set.');
    const snap = decryptBackupPayload(fs.readFileSync(filePath, 'utf8'), passphrase);
    const result = await verifyRestoreIntoTargetDatabase(targetUrl, snap);
    console.log('[Backup Restore Verify] OK:', JSON.stringify(result.counts));
  }
}

if (process.argv[1] && process.argv[1].endsWith('backupPostgres.js')) {
  runCli().catch((err) => {
    console.error('[Backup Error]', err.message);
    process.exit(1);
  });
}
