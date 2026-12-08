import { describe, expect, it } from "vitest";
import { syncBatchSchema } from "../../../../lib/sync/schema";

const uuid = "5f2c870d-b427-49b5-a083-85447f92cc01";
const op = (index: number) => ({
  op_id: `5f2c870d-b427-49b5-a083-${index.toString().padStart(12, "0")}`,
  client_mutation_id: "5f2c870d-b427-49b5-a083-85447f92cc02",
  table_name: "learners", mutation_type: "create", record_id: uuid,
  client_sync_version: 1, payload: { id: uuid, first_name: "A", last_name: "Learner" },
});

describe("syncBatchSchema", () => {
  it("accepts a valid batch of up to 50 operations", () => {
    expect(syncBatchSchema.safeParse({ mutations: [op(1)] }).success).toBe(true);
    expect(syncBatchSchema.safeParse({ mutations: Array.from({ length: 50 }, (_, i) => op(i + 1)) }).success).toBe(true);
  });
  it("rejects oversized, malformed and invalid score or grade values", () => {
    expect(syncBatchSchema.safeParse({ mutations: Array.from({ length: 51 }, (_, i) => op(i + 1)) }).success).toBe(false);
    expect(syncBatchSchema.safeParse({ mutations: [{ ...op(1), unexpected: true }] }).success).toBe(false);
    expect(syncBatchSchema.safeParse({ mutations: [{ ...op(1), table_name: "classes", payload: { id: uuid, grade_level: 13 } }] }).success).toBe(false);
    expect(syncBatchSchema.safeParse({ mutations: [{ ...op(1), table_name: "assessment_scores", payload: { id: uuid, raw_score: -1 } }] }).success).toBe(false);
  });
});
