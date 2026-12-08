import { db, type LocalEntity } from "@/lib/db/bridgeDexie";
import { localMutations } from "@/lib/db/mutationInterceptor";

export const ATTENDANCE_STATUSES = ["Present", "Absent (Excused)", "Absent (Unexcused)", "Late"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export interface AttendanceLearner {
  id: string;
  learner_number: string;
  first_name: string;
  last_name: string;
  school_id: string;
}

export interface AttendanceClass {
  id: string;
  school_id: string;
  grade_level: number;
  section_name: string;
  academic_year: number;
  is_transition_grade: boolean;
}

export function attendanceKey(learnerId: string, classId: string, date: string): string {
  return `${learnerId}\u0000${classId}\u0000${date}`;
}

export async function loadAttendanceClasses(): Promise<AttendanceClass[]> {
  const [classes, enrollments] = await Promise.all([
    db.entities.where("table_name").equals("classes").toArray(),
    db.entities.where("table_name").equals("class_enrollments").toArray(),
  ]);
  const activeClassIds = new Set(enrollments.filter((row) => !row.deleted_at && !row.withdrawn_on).map((row) => String(row.class_id)));
  return classes.filter((row) => !row.deleted_at && activeClassIds.has(row.id))
    .map((row) => ({
      id: row.id,
      school_id: String(row.school_id ?? ""),
      grade_level: Number(row.grade_level),
      section_name: String(row.section_name ?? "A"),
      academic_year: Number(row.academic_year),
      is_transition_grade: Boolean(row.is_transition_grade),
    })).filter((row) => row.grade_level >= 1 && row.grade_level <= 12)
    .sort((a, b) => a.grade_level - b.grade_level || a.section_name.localeCompare(b.section_name));
}

export async function loadClassLearners(classId: string): Promise<AttendanceLearner[]> {
  const [enrollments, learners] = await Promise.all([
    db.entities.where("table_name").equals("class_enrollments").toArray(),
    db.entities.where("table_name").equals("learners").toArray(),
  ]);
  const byId = new Map(learners.filter((row) => !row.deleted_at).map((row) => [row.id, row]));
  return enrollments.filter((row) => row.class_id === classId && !row.deleted_at && !row.withdrawn_on)
    .flatMap((row) => {
      const learner = byId.get(String(row.learner_id));
      if (!learner) return [];
      return [{
        id: learner.id,
        learner_number: String(learner.learner_number ?? ""),
        first_name: String(learner.first_name ?? ""),
        last_name: String(learner.last_name ?? ""),
        school_id: String(learner.school_id ?? row.school_id ?? ""),
      }];
    }).sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name));
}

export async function loadAttendance(classId: string, date: string): Promise<Map<string, LocalEntity>> {
  const records = await db.entities.where("table_name").equals("attendance_records").toArray();
  const matches = records.filter((row) => row.class_id === classId && row.attendance_date === date && !row.deleted_at);
  return new Map(matches.map((row) => [attendanceKey(String(row.learner_id), classId, date), row]));
}

export async function saveAttendanceStatus(input: {
  learner: AttendanceLearner;
  classId: string;
  date: string;
  status: AttendanceStatus;
  note?: string;
}): Promise<LocalEntity> {
  const { learner, classId, date, status, note = "" } = input;
  const records = await db.entities.where("table_name").equals("attendance_records").toArray();
  const existing = records.find((row) => row.learner_id === learner.id && row.class_id === classId && row.attendance_date === date);
  // Tenant and recorder fields are deliberately controlled here, never copied from a form.
  const payload = { learner_id: learner.id, class_id: classId, attendance_date: date, status, note: note.trim(), school_id: learner.school_id };
  return existing
    ? localMutations.update("attendance_records", existing.id, payload)
    : localMutations.create("attendance_records", payload);
}

export async function markClassPresent(learners: AttendanceLearner[], classId: string, date: string): Promise<void> {
  await db.transaction("rw", db.entities, db.outbox_mutations, async () => {
    for (const learner of learners) {
      const records = await db.entities.where("table_name").equals("attendance_records").toArray();
      const existing = records.find((row) => row.learner_id === learner.id && row.class_id === classId && row.attendance_date === date);
      if (existing?.status === "Present") continue;
      const payload = { learner_id: learner.id, class_id: classId, attendance_date: date, status: "Present", note: "", school_id: learner.school_id };
      if (existing) await localMutations.update("attendance_records", existing.id, payload);
      else await localMutations.create("attendance_records", payload);
    }
  });
}

export async function seedSamplePilotRoster(): Promise<void> {
  const schoolId = "pilot-school-workflow-a";
  const classId = "pilot-class-grade-4-a";
  await db.transaction("rw", db.entities, db.outbox_mutations, async () => {
    const [school, classRow] = await Promise.all([db.entities.get(schoolId), db.entities.get(classId)]);
    if (!school) await localMutations.create("schools", { id: schoolId, name: "Bridge Pilot School", region: "Pilot" });
    if (!classRow) await localMutations.create("classes", { id: classId, school_id: schoolId, grade_level: 4, section_name: "A", academic_year: new Date().getFullYear(), is_transition_grade: true });
    for (let index = 1; index <= 45; index += 1) {
      const suffix = String(index).padStart(2, "0");
      const learnerId = `pilot-learner-${suffix}`;
      const learner = await db.entities.get(learnerId);
      if (!learner) await localMutations.create("learners", { id: learnerId, school_id: schoolId, learner_number: `PILOT-${suffix}`, first_name: `Learner ${suffix}`, last_name: "Pilot" });
      const enrollmentId = `pilot-enrollment-${suffix}`;
      if (!(await db.entities.get(enrollmentId))) await localMutations.create("class_enrollments", { id: enrollmentId, school_id: schoolId, class_id: classId, learner_id: learnerId });
    }
  });
}
