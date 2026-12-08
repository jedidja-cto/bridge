import { db, type EntityTableName, type LocalEntity, type MutationType, type OutboxMutation } from "./bridgeDexie";

export type MutationInput = Record<string, unknown> & { id?: string };

function newUuid(): string {
  return globalThis.crypto.randomUUID();
}

function isQuotaExceeded(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown; inner?: unknown; cause?: unknown };
  return candidate.name === "QuotaExceededError"
    || candidate.code === 22
    || isQuotaExceeded(candidate.inner)
    || isQuotaExceeded(candidate.cause);
}

export class LocalStorageQuotaError extends Error {
  constructor(options?: ErrorOptions) {
    super("This device is out of storage. Free space before saving more offline changes.", options);
    this.name = "LocalStorageQuotaError";
  }
}

async function commitMutation(
  tableName: EntityTableName,
  mutationType: MutationType,
  input: MutationInput,
): Promise<LocalEntity> {
  const now = new Date().toISOString();
  const clientMutationId = newUuid();
  const entityId = input.id ?? newUuid();

  try {
    return await db.transaction("rw", db.entities, db.outbox_mutations, async () => {
      const existing = await db.entities.get(entityId);
      const latestEnvelope = await db.outbox_mutations.orderBy("created_at_epoch").last();
      const createdAtEpoch = Math.max(Date.now(), (latestEnvelope?.created_at_epoch ?? 0) + 1);
      const entity: LocalEntity = {
        ...(existing ?? {}),
        ...input,
        id: entityId,
        table_name: tableName,
        sync_version: (existing?.sync_version ?? 0) + 1,
        client_mutation_id: clientMutationId,
        created_at: existing?.created_at ?? now,
        updated_at: now,
        deleted_at: mutationType === "soft_delete" ? now : (input.deleted_at as string | null | undefined) ?? existing?.deleted_at ?? null,
      };
      const envelope: OutboxMutation = {
        op_id: newUuid(),
        client_mutation_id: clientMutationId,
        table_name: tableName,
        mutation_type: mutationType,
        record_id: entityId,
        payload: entity,
        client_sync_version: entity.sync_version,
        created_at_epoch: createdAtEpoch,
        sync_attempts: 0,
        status: "pending",
      };

      await db.entities.put(entity);
      await db.outbox_mutations.add(envelope);
      return entity;
    });
  } catch (error) {
    if (isQuotaExceeded(error)) throw new LocalStorageQuotaError({ cause: error });
    throw error;
  }
}

export const localMutations = {
  create(tableName: EntityTableName, input: MutationInput) {
    return commitMutation(tableName, "create", input);
  },
  update(tableName: EntityTableName, id: string, changes: MutationInput) {
    return commitMutation(tableName, "update", { ...changes, id });
  },
  softDelete(tableName: EntityTableName, id: string) {
    return commitMutation(tableName, "soft_delete", { id });
  },
};

export async function setOutboxStatus(opId: string, status: OutboxMutation["status"]): Promise<void> {
  await db.outbox_mutations.update(opId, { status });
}
