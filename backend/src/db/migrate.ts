import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256Hex } from '../utils/crypto.js';
import { rawExec, rawQuery, closeDb } from './pool.js';

export function resolveMigrationsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'db', 'migrations'),
    path.resolve(process.cwd(), '..', 'db', 'migrations'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../db/migrations'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../db/migrations'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  throw new Error(`Could not locate db/migrations directory from ${process.cwd()}`);
}

export async function runMigrations(): Promise<string[]> {
  const migrationsDir = resolveMigrationsDir();
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  await rawExec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRes = await rawQuery<{ version: string; checksum: string }>(
    'SELECT version, checksum FROM schema_migrations ORDER BY version ASC'
  );
  const applied = new Map(appliedRes.rows.map((r) => [r.version, r.checksum]));
  const newlyApplied: string[] = [];

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const checksum = sha256Hex(sql);
    const existing = applied.get(file);

    if (existing) {
      if (existing !== checksum) {
        throw new Error(`Migration checksum mismatch for ${file}: forward-only discipline violated`);
      }
      continue;
    }

    await rawExec(sql);
    await rawQuery('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [file, checksum]);
    newlyApplied.push(file);
  }

  return newlyApplied;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .then((applied) => {
      console.log(JSON.stringify({ ok: true, applied }));
      return closeDb();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
