import fs from 'node:fs';
import path from 'node:path';
import { closeDb, ensureDbReady, rawQuery } from '../db/pool.js';
import { decryptSecret, encryptSecret, sha256Hex } from '../utils/crypto.js';

async function main() {
  await ensureDbReady();
  const tenants = await rawQuery('SELECT id, slug, name, plan, status FROM tenants ORDER BY created_at ASC');
  const agents = await rawQuery('SELECT id, tenant_id, name, status FROM agents ORDER BY created_at ASC');
  const docs = await rawQuery('SELECT id, tenant_id, title, content_sha256 FROM documents ORDER BY created_at ASC');
  const audits = await rawQuery('SELECT COUNT(*)::text AS count FROM audit_logs');

  const snapshot = {
    createdAt: new Date().toISOString(),
    tenants: tenants.rows,
    agents: agents.rows,
    documents: docs.rows,
    auditCount: Number(audits.rows[0]?.count ?? 0),
  };

  const json = JSON.stringify(snapshot, null, 2);
  const encrypted = encryptSecret(json);
  const backupsDir = path.resolve(process.cwd(), '..', 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const backupPath = path.join(backupsDir, 'agentsphere-backup.enc');
  fs.writeFileSync(backupPath, encrypted, 'utf8');

  // Restore verification roundtrip
  const restoredJson = decryptSecret(fs.readFileSync(backupPath, 'utf8'));
  const restored = JSON.parse(restoredJson) as typeof snapshot;
  if (sha256Hex(json) !== sha256Hex(restoredJson) || restored.tenants.length !== snapshot.tenants.length) {
    throw new Error('Backup/restore checksum verification failed');
  }

  console.log(
    JSON.stringify({
      ok: true,
      backupPath,
      checksum: sha256Hex(json),
      tenantsCount: restored.tenants.length,
      agentsCount: restored.agents.length,
      documentsCount: restored.documents.length,
      auditCount: restored.auditCount,
    })
  );
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
