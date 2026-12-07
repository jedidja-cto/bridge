import { db, type LocalEntity, type OutboxMutation } from "../db/bridgeDexie";

export interface SyncResponse {
  processed_ops: string[];
  conflict_items: Array<{ op_id: string; record_id: string; reason: string }>;
  delta_entities: LocalEntity[];
  server_time?: string;
}

function accessToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (!key?.startsWith("sb-") || !key.endsWith("-auth-token")) continue;
    try {
      const session = JSON.parse(localStorage.getItem(key) ?? "null") as { access_token?: unknown } | null;
      if (typeof session?.access_token === "string") return session.access_token;
    } catch { /* Ignore unrelated or stale browser storage. */ }
  }
  return undefined;
}

let activeSync: Promise<void> | undefined;
async function registerBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const syncRegistration = registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };
    await syncRegistration.sync?.register("bridge-sync");
  } catch { /* Background Sync is optional. */ }
}
export function syncNow(): Promise<void> {
  if (activeSync) return activeSync;
  activeSync = drainOutbox().catch(async (error: unknown) => {
    await registerBackgroundSync();
    throw error;
  }).finally(() => { activeSync = undefined; });
  return activeSync;
}

export async function drainOutbox(): Promise<void> {
  const token = accessToken();
  if (!token) return;
  if (!navigator.onLine) { await registerBackgroundSync(); return; }
  const pending = await db.outbox_mutations.where("status").equals("pending").sortBy("created_at_epoch");
  const cursorKey = "bridge.sync.delta-cursor";
  const batchCount = Math.max(1, Math.ceil(pending.length / 50));
  for (let batchIndex = 0; batchIndex < batchCount; batchIndex += 1) {
    const offset = batchIndex * 50;
    const batch: OutboxMutation[] = pending.slice(offset, offset + 50);
    const response = await fetch("/api/v1/sync", {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ mutations: batch, delta_since: localStorage.getItem(cursorKey) ?? undefined }),
    });
    if (!response.ok) throw new Error(`Sync failed (${response.status})`);
    const result = await response.json() as SyncResponse;
    await db.transaction("rw", db.entities, db.outbox_mutations, async () => {
      await db.outbox_mutations.bulkUpdate(result.processed_ops.map((key) => ({ key, changes: { status: "synced" as const } })));
      for (const entity of result.delta_entities) {
        const local = await db.entities.get(entity.id);
        if (!local || local.sync_version <= entity.sync_version) await db.entities.put(entity);
      }
    });
    if (result.server_time) localStorage.setItem(cursorKey, result.server_time);
    if (result.conflict_items.length && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("bridge:sync-conflicts", { detail: result.conflict_items }));
    }
  }
}
