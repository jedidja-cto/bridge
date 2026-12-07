import Dexie, { type EntityTable } from "dexie";

export const ENTITY_TABLES = [
  "schools",
  "academic_terms",
  "users",
  "classes",
  "subjects",
  "learners",
  "class_enrollments",
  "subject_enrollments",
  "attendance_records",
  "assessments",
  "assessment_scores",
  "term_reports",
  "risk_flags",
  "support_interventions",
] as const;

export type EntityTableName = (typeof ENTITY_TABLES)[number];
export type MutationType = "create" | "update" | "soft_delete";
export type OutboxStatus = "pending" | "synced" | "failed";

export interface LocalEntity {
  id: string;
  table_name: EntityTableName;
  sync_version: number;
  client_mutation_id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  [field: string]: unknown;
}

export interface OutboxMutation {
  [field: string]: unknown;
  op_id: string;
  client_mutation_id: string;
  table_name: EntityTableName;
  mutation_type: MutationType;
  record_id: string;
  payload: LocalEntity;
  client_sync_version: number;
  created_at_epoch: number;
  sync_attempts: number;
  status: OutboxStatus;
}

export class BridgeDexie extends Dexie {
  entities!: EntityTable<LocalEntity, string>;
  outbox_mutations!: EntityTable<OutboxMutation, "op_id">;

  constructor(name = "BridgeLocal") {
    super(name);
    this.version(1).stores({
      entities: "id, table_name, sync_version, updated_at, [table_name+id]",
      outbox_mutations: "op_id, client_mutation_id, table_name, record_id, client_sync_version, created_at_epoch, status, [status+created_at_epoch]",
    });
  }
}

export const db = new BridgeDexie();
