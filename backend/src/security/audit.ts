import type { DbClient } from '../db/pool.js';

export interface AuditEntryInput {
  tenantId: string | null;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string;
  metadata?: Record<string, unknown>;
}

export async function recordAudit(db: DbClient, entry: AuditEntryInput): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (tenant_id, actor_user_id, actor_role, action, resource_type, resource_id, request_id, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [
      entry.tenantId,
      entry.actorUserId,
      entry.actorRole,
      entry.action,
      entry.resourceType,
      entry.resourceId ?? null,
      entry.requestId ?? 'req',
      JSON.stringify(entry.metadata ?? {}),
    ]
  );
}
