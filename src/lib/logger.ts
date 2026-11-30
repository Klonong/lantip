import type { AppDatabase } from "@/db";
import { auditLogs } from "@/db/schema";

export type LogLevel = "info" | "warn" | "error";

export function logStructured(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {}
): void {
  const payload = {
    timestamp: new Date().toISOString(),
    level,
    service: "lantip-swp-api",
    event,
    ...fields,
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else if (process.env.NODE_ENV !== "test") {
    console.log(line);
  }
}

export async function recordAuditLog(
  db: AppDatabase,
  entry: {
    correlationId: string;
    actor?: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    status: "SUCCESS" | "REJECTED" | "ERROR";
    httpStatus?: number;
    latencyMs?: number;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      correlationId: entry.correlationId,
      actor: entry.actor ?? "api-client",
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      status: entry.status,
      httpStatus: entry.httpStatus ?? null,
      latencyMs: entry.latencyMs ?? null,
      metadata: entry.metadata ?? null,
    });
  } catch (err) {
    logStructured("warn", "audit_log_write_failed", {
      correlationId: entry.correlationId,
      action: entry.action,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
