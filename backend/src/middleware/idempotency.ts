import type { DbClient } from '../db/pool.js';
import { sha256Hex } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';

export async function checkOrStoreIdempotency<T>(
  db: DbClient,
  tenantId: string,
  idemKey: string | undefined,
  method: string,
  path: string,
  body: unknown,
  handler: () => Promise<{ status: number; payload: T }>
): Promise<{ status: number; payload: T; replayed: boolean }> {
  if (!idemKey) {
    const res = await handler();
    return { ...res, replayed: false };
  }

  const reqHash = sha256Hex(JSON.stringify(body ?? {}));
  const existing = await db.query<{
    request_hash: string;
    status_code: number;
    response_body: T;
  }>(
    `SELECT request_hash, status_code, response_body
     FROM idempotency_keys
     WHERE tenant_id = $1 AND idem_key = $2 AND method = $3 AND path = $4`,
    [tenantId, idemKey, method, path]
  );

  if (existing.rows[0]) {
    if (existing.rows[0].request_hash !== reqHash) {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency-Key was already used with a different request payload.'
      );
    }
    return {
      status: existing.rows[0].status_code,
      payload: existing.rows[0].response_body,
      replayed: true,
    };
  }

  const res = await handler();
  await db.query(
    `INSERT INTO idempotency_keys (tenant_id, idem_key, method, path, request_hash, status_code, response_body)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     ON CONFLICT (tenant_id, idem_key, method, path) DO NOTHING`,
    [tenantId, idemKey, method, path, reqHash, res.status, JSON.stringify(res.payload)]
  );

  return { ...res, replayed: false };
}
