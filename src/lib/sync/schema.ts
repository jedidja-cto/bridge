import { z } from "zod";

const mutationSchema = z.object({
  op_id: z.string().uuid(),
  client_mutation_id: z.string().uuid(),
  table_name: z.enum(["academic_terms", "classes", "learners", "class_enrollments", "subject_enrollments", "attendance_records", "assessments", "assessment_scores", "term_reports", "risk_flags", "support_interventions"]),
  mutation_type: z.enum(["create", "update", "soft_delete"]),
  record_id: z.string().uuid(),
  payload: z.record(z.string(), z.unknown()),
  client_sync_version: z.number().int().min(1).safe(),
}).strict().superRefine((mutation, ctx) => {
  const payload = mutation.payload;
  if (payload.id !== mutation.record_id) ctx.addIssue({ code: "custom", message: "payload id must match record_id", path: ["payload", "id"] });
  for (const field of ["created_at", "updated_at"] as const) {
    if (payload[field] !== undefined && (typeof payload[field] !== "string" || !z.string().datetime({ offset: true }).safeParse(payload[field]).success)) {
      ctx.addIssue({ code: "custom", message: `${field} must be an ISO timestamp`, path: ["payload", field] });
    }
  }
  if (payload.grade_level !== undefined && (typeof payload.grade_level !== "number" || !Number.isInteger(payload.grade_level) || payload.grade_level < 1 || payload.grade_level > 12)) {
    ctx.addIssue({ code: "custom", message: "grade_level must be between 1 and 12", path: ["payload", "grade_level"] });
  }
  if (payload.raw_score !== undefined && (typeof payload.raw_score !== "number" || !Number.isFinite(payload.raw_score) || payload.raw_score < 0)) {
    ctx.addIssue({ code: "custom", message: "raw_score must be non-negative", path: ["payload", "raw_score"] });
  }
});

export const syncBatchSchema = z.object({
  mutations: z.array(mutationSchema).max(50).default([]),
  delta_since: z.string().datetime({ offset: true }).optional(),
}).strict();
