import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "./bridgeDexie";
import { createEmergencyBackup } from "./backup";
import { localMutations, LocalStorageQuotaError, setOutboxStatus } from "./mutationInterceptor";

describe("local-first mutation interceptor", () => {
  beforeEach(async () => {
    await db.open();
    await db.transaction("rw", db.entities, db.outbox_mutations, async () => {
      await db.entities.clear();
      await db.outbox_mutations.clear();
    });
  });

  afterEach(async () => {
    await db.close();
    vi.restoreAllMocks();
  });

  it("writes entity and outbox atomically with distinct UUIDv4 keys", async () => {
    const entity = await localMutations.create("learners", { learner_number: "P3-01", first_name: "Local", last_name: "Learner" });
    const [savedEntity] = await db.entities.where("id").equals(entity.id).toArray();
    const [envelope] = await db.outbox_mutations.toArray();

    expect(savedEntity).toMatchObject({ id: entity.id, sync_version: 1, learner_number: "P3-01" });
    expect(envelope).toMatchObject({ record_id: entity.id, mutation_type: "create", status: "pending", client_sync_version: 1 });
    expect(envelope.op_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(envelope.client_mutation_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(envelope.op_id).not.toBe(envelope.client_mutation_id);
    expect(envelope.payload).toEqual(savedEntity);
  });

  it("rolls back the entity write and reports quota exhaustion", async () => {
    vi.spyOn(db.outbox_mutations, "add").mockRejectedValue(new DOMException("storage full", "QuotaExceededError"));

    await expect(localMutations.create("learners", { learner_number: "P3-QUOTA" })).rejects.toBeInstanceOf(LocalStorageQuotaError);
    expect(await db.entities.count()).toBe(0);
    expect(await db.outbox_mutations.count()).toBe(0);
  });

  it("increments and decrements pending count as queue state changes", async () => {
    const first = await localMutations.create("schools", { name: "One", region: "North" });
    const second = await localMutations.create("schools", { name: "Two", region: "South" });
    expect(await db.outbox_mutations.where("status").equals("pending").count()).toBe(2);
    const envelopes = await db.outbox_mutations.orderBy("created_at_epoch").toArray();
    expect(envelopes[0]?.record_id).toBe(first.id);
    expect(envelopes[1]?.record_id).toBe(second.id);

    await setOutboxStatus(envelopes[0]!.op_id, "synced");
    expect(await db.outbox_mutations.where("status").equals("pending").count()).toBe(1);
    await setOutboxStatus(envelopes[1]!.op_id, "synced");
    expect(await db.outbox_mutations.where("status").equals("pending").count()).toBe(0);
  });

  it("exports cached entities and queued records as JSON-safe data", async () => {
    await localMutations.create("attendance_records", { learner_id: "learner-1", status: "Present" });
    const backup = await createEmergencyBackup();
    const parsed = JSON.parse(JSON.stringify(backup)) as typeof backup;

    expect(parsed.format).toBe("bridge-local-backup-v1");
    expect(parsed.entities).toHaveLength(1);
    expect(parsed.entities[0]).toMatchObject({ table_name: "attendance_records", status: "Present" });
    expect(parsed.outbox_mutations).toHaveLength(1);
    expect(parsed.outbox_mutations[0]?.status).toBe("pending");
  });
});
