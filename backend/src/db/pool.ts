import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import { env } from '../config/env.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

let pgPool: pg.Pool | null = null;
let pgliteInstance: PGlite | null = null;
let initPromise: Promise<void> | null = null;

function resolvePgliteDir(): string | undefined {
  if (process.env.PGLITE_DATA_DIR) return process.env.PGLITE_DATA_DIR;
  if (env.nodeEnv === 'test') return undefined;
  if (env.isVercel) return '/tmp/.agentsphere-pglite';
  const cwd = process.cwd();
  const root = fs.existsSync(path.join(cwd, 'db', 'migrations')) ? cwd : path.resolve(cwd, '..');
  return path.join(root, '.local-pglite');
}

async function getRawClient(): Promise<{ kind: 'pg'; pool: pg.Pool } | { kind: 'pglite'; db: PGlite }> {
  if (env.databaseUrl) {
    if (!pgPool) {
      const useSsl = !env.databaseUrl.includes('localhost') && !env.databaseUrl.includes('127.0.0.1');
      pgPool = new pg.Pool({
        connectionString: env.databaseUrl,
        max: env.isVercel ? 5 : 20,
        idleTimeoutMillis: 10_000,
        connectionTimeoutMillis: 10_000,
        ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      });
    }
    return { kind: 'pg', pool: pgPool };
  }

  if (!pgliteInstance) {
    const dir = resolvePgliteDir();
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      pgliteInstance = new PGlite(dir);
    } else {
      pgliteInstance = new PGlite();
    }
    await pgliteInstance.waitReady;
  }
  return { kind: 'pglite', db: pgliteInstance };
}

export async function rawQuery<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  const client = await getRawClient();
  if (client.kind === 'pg') {
    const res = await client.pool.query(sql, params);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  }
  const res = await client.db.query<T>(sql, params);
  return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
}

export async function rawExec(sql: string): Promise<void> {
  const client = await getRawClient();
  if (client.kind === 'pg') {
    await client.pool.query(sql);
    return;
  }
  await client.db.exec(sql);
}

let initDone = false;

/**
 * Ensures migrations and baseline seed data exist once per process/cold-start.
 */
export async function ensureDbReady(): Promise<void> {
  if (initDone) return;
  if (!initPromise) {
    initPromise = (async () => {
      const { runMigrations } = await import('./migrate.js');
      const { seedIfEmpty } = await import('./seed.js');
      await runMigrations();
      await seedIfEmpty();
      initDone = true;
    })();
  }
  return initPromise;
}

export async function withRawTransaction<T>(fn: (db: DbClient) => Promise<T>): Promise<T> {
  const client = await getRawClient();

  if (client.kind === 'pg') {
    const conn = await client.pool.connect();
    try {
      await conn.query('BEGIN');
      const wrapped: DbClient = {
        async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await conn.query(sql, params);
          return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
        },
      };
      const result = await fn(wrapped);
      await conn.query('COMMIT');
      return result;
    } catch (err) {
      await conn.query('ROLLBACK');
      throw err;
    } finally {
      conn.release();
    }
  }

  return client.db.transaction(async (tx) => {
    const wrapped: DbClient = {
      async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await tx.query<R>(sql, params);
        return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
      },
    };
    return fn(wrapped);
  });
}

export async function withTransaction<T>(fn: (db: DbClient) => Promise<T>): Promise<T> {
  await ensureDbReady();
  return withRawTransaction(fn);
}

/**
 * Runs a callback inside a transaction with PostgreSQL RLS session variables bound.
 */
export async function withTenantTx<T>(
  scope: { tenantId?: string | null; isPlatformAdmin?: boolean; skipEnsure?: boolean },
  fn: (db: DbClient) => Promise<T>
): Promise<T> {
  const runner = scope.skipEnsure ? withRawTransaction : withTransaction;
  return runner(async (db) => {
    if (scope.isPlatformAdmin) {
      await db.query(`SELECT set_config('app.platform_admin', 'true', true)`);
    } else {
      await db.query(`SELECT set_config('app.platform_admin', 'false', true)`);
    }
    if (scope.tenantId) {
      await db.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [scope.tenantId]);
    } else {
      await db.query(`SELECT set_config('app.current_tenant_id', '', true)`);
    }
    return fn(db);
  });
}

export async function closeDb(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
  initPromise = null;
  initDone = false;
}

export function resetInitForTests(): void {
  initPromise = null;
  initDone = false;
}
