import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db/bridgeDexie";
import { AttendanceRegister } from "@/components/AttendanceRegister";
import { attendanceKey, loadAttendance, loadAttendanceClasses, loadClassLearners, markClassPresent, saveAttendanceStatus, seedSamplePilotRoster, type AttendanceLearner } from "./register";

const testDate = "2026-12-08";
const learners: AttendanceLearner[] = Array.from({ length: 45 }, (_, index) => {
  const suffix = String(index + 1).padStart(2, "0");
  return { id: `test-learner-${suffix}`, learner_number: `T-${suffix}`, first_name: `Learner ${suffix}`, last_name: "Test", school_id: "test-school" };
});

async function clearDb() {
  await db.transaction("rw", db.entities, db.outbox_mutations, async () => {
    await db.entities.clear(); await db.outbox_mutations.clear();
  });
}

describe("Workflow A attendance register", () => {
  beforeEach(async () => { await db.open(); await clearDb(); });
  afterEach(async () => { await db.close(); });

  it("marks a 45-learner class present in under one second and queues each record", async () => {
    const started = performance.now();
    await markClassPresent(learners, "test-class", testDate);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(1000);
    expect(await db.entities.where("table_name").equals("attendance_records").count()).toBe(45);
    expect(await db.outbox_mutations.where("status").equals("pending").count()).toBe(45);
    const records = await db.entities.where("table_name").equals("attendance_records").toArray();
    expect(records.every((record) => record.status === "Present")).toBe(true);
  });

  it("updates one learner class date row for each exception toggle", async () => {
    const learner = learners[0]!;
    for (const status of ["Absent (Excused)", "Absent (Unexcused)", "Late"] as const) {
      await saveAttendanceStatus({ learner, classId: "test-class", date: testDate, status });
    }
    const records = await db.entities.where("table_name").equals("attendance_records").toArray();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ learner_id: learner.id, class_id: "test-class", attendance_date: testDate, status: "Late" });
    expect(await db.outbox_mutations.where("status").equals("pending").count()).toBe(3);
  });

  it("restores saved attendance state from IndexedDB offline", async () => {
    await saveAttendanceStatus({ learner: learners[2]!, classId: "test-class", date: testDate, status: "Absent (Excused)", note: "Clinic" });
    const reopened = await loadAttendance("test-class", testDate);
    expect(reopened.get(attendanceKey(learners[2]!.id, "test-class", testDate))).toMatchObject({ status: "Absent (Excused)", note: "Clinic" });
  });

  it("loads exactly 45 deterministic sample learners in a transition grade", async () => {
    await seedSamplePilotRoster();
    const classes = await loadAttendanceClasses();
    expect(classes[0]).toMatchObject({ id: "pilot-class-grade-4-a", is_transition_grade: true });
    expect(await loadClassLearners("pilot-class-grade-4-a")).toHaveLength(45);
  });

  it("supports the mark all present action from the register UI", async () => {
    await seedSamplePilotRoster();
    const host = document.createElement("div");
    document.body.append(host);
    const root: Root = createRoot(host);
    try {
      await act(async () => { root.render(createElement(AttendanceRegister)); await new Promise((resolve) => setTimeout(resolve, 20)); });
      const button = [...host.querySelectorAll("button")].find((item) => item.textContent?.includes("Mark All Present"));
      expect(button).toBeTruthy();
      await act(async () => { button?.click(); await new Promise((resolve) => setTimeout(resolve, 20)); });
      expect(await db.entities.where("table_name").equals("attendance_records").count()).toBe(45);
      expect(host.textContent).toContain("45");
    } finally {
      await act(async () => { root.unmount(); });
      host.remove();
    }
  });
});
