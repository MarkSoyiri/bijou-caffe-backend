import { AuditLogModel } from "./audit.model.js";

export async function recordAudit(input: {
  actor?: { id?: string | null; role?: string | null; email?: string | null } | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  reason?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
}) {
  try {
    await AuditLogModel.create({
      actorId: input.actor?.id || null,
      actorRole: input.actor?.role || null,
      actorEmail: input.actor?.email || null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId || null,
      reason: input.reason || null,
      before: input.before ?? null,
      after: input.after ?? null,
      metadata: input.metadata ?? null,
    });
  } catch {
    // Audit logging must not block primary operation.
  }
}
