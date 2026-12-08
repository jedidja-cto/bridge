import { db, type LocalEntity, type OutboxMutation } from "./bridgeDexie";

export interface EmergencyBackup {
  format: "bridge-local-backup-v1";
  exported_at: string;
  entities: LocalEntity[];
  outbox_mutations: OutboxMutation[];
}

export async function createEmergencyBackup(): Promise<EmergencyBackup> {
  return db.transaction("r", db.entities, db.outbox_mutations, async () => ({
    format: "bridge-local-backup-v1",
    exported_at: new Date().toISOString(),
    entities: await db.entities.toArray(),
    outbox_mutations: await db.outbox_mutations.orderBy("created_at_epoch").toArray(),
  }));
}

export async function downloadEmergencyBackup(): Promise<void> {
  const backup = await createEmergencyBackup();
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `bridge-offline-backup-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
