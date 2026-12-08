import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, type OutboxMutation } from "../db/bridgeDexie";
import { drainOutbox } from "./client";

function mutation(index: number): OutboxMutation {
  const id = crypto.randomUUID();
  return {
    op_id: crypto.randomUUID(), client_mutation_id: crypto.randomUUID(), table_name: "learners",
    mutation_type: "create", record_id: id,
    payload: { id, table_name: "learners", sync_version: 1, client_mutation_id: crypto.randomUUID(), created_at: "2026-01-01", updated_at: "2026-01-01", deleted_at: null, first_name: `Learner ${index}` },
    client_sync_version: 1, created_at_epoch: index, sync_attempts: 0, status: "pending",
  };
}

describe("outbox sync", () => {
  beforeEach(async () => {
    await db.transaction("rw", db.entities, db.outbox_mutations, async () => {
      await db.entities.clear(); await db.outbox_mutations.clear();
    });
    localStorage.setItem("sb-test-auth-token", JSON.stringify({ access_token: "test-token" }));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });
  afterEach(async () => {
    vi.restoreAllMocks(); localStorage.clear();
    await db.outbox_mutations.clear(); await db.entities.clear();
  });

  it("sends ordered batches of 50, acknowledges operations and merges deltas", async () => {
    const records = Array.from({ length: 51 }, (_, index) => mutation(index + 1));
    await db.outbox_mutations.bulkAdd(records);
    const remote = { ...records[0]!.payload, sync_version: 2 };
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const batch = JSON.parse(String(init?.body)) as { mutations: OutboxMutation[] };
      return new Response(JSON.stringify({ processed_ops: batch.mutations.map((item) => item.op_id), conflict_items: [], delta_entities: batch.mutations.length === 50 ? [remote] : [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await drainOutbox();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).mutations).toHaveLength(50);
    expect((await db.outbox_mutations.where("status").equals("synced").count())).toBe(51);
    expect(await db.entities.get(remote.id)).toMatchObject({ sync_version: 2 });
  });

  it("surfaces returned conflict items without blocking the queue", async () => {
    const item = mutation(1); await db.outbox_mutations.add(item);
    const listener = vi.fn(); window.addEventListener("bridge:sync-conflicts", listener);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ processed_ops: [item.op_id], conflict_items: [{ op_id: item.op_id, record_id: item.record_id, reason: "stale" }], delta_entities: [] }), { status: 200 })));
    await drainOutbox();
    expect(listener).toHaveBeenCalledTimes(1);
    expect((await db.outbox_mutations.get(item.op_id))?.status).toBe("synced");
    window.removeEventListener("bridge:sync-conflicts", listener);
  });
});
