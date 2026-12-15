// Zero-downtime DATA_ENCRYPTION_KEY rotation script for driver_registrations KYC/bank fields
import { db } from '../db.js';

async function main() {
  if (!process.env.DATA_ENCRYPTION_KEY) {
    throw new Error('DATA_ENCRYPTION_KEY must be set to the new primary key.');
  }
  await db.initPostgres().catch(() => {});
  const summary = await db.rotateAllDriverEncryptionKeys();
  console.log('[Key Rotation] Completed:', JSON.stringify(summary));
  if (db.pgPool) await db.pgPool.end();
}

main().catch((err) => {
  console.error('[Key Rotation Error]', err.message);
  process.exit(1);
});
