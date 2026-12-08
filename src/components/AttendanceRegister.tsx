"use client";

import React, { Component, useCallback, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from "react";
import { ATTENDANCE_STATUSES, attendanceKey, loadAttendance, loadAttendanceClasses, loadClassLearners, markClassPresent, saveAttendanceStatus, seedSamplePilotRoster, type AttendanceClass, type AttendanceLearner, type AttendanceStatus } from "@/lib/attendance/register";
import type { LocalEntity } from "@/lib/db/bridgeDexie";

const shortLabel: Record<AttendanceStatus, string> = {
  Present: "Present", "Absent (Excused)": "Excused", "Absent (Unexcused)": "Unexcused", Late: "Late",
};

export class AttendanceErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo): void { console.error("Attendance register recovered from malformed local data", error, info.componentStack); }
  render(): ReactNode {
    if (this.state.failed) return <main className="page-shell"><section className="attendance-empty"><h1>Register needs a refresh</h1><p>A local roster record could not be displayed. Reload the page to try again.</p></section></main>;
    return this.props.children;
  }
}

function todayLocal(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function AttendanceRegister() {
  const [classes, setClasses] = useState<AttendanceClass[]>([]);
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [learners, setLearners] = useState<AttendanceLearner[]>([]);
  const [attendance, setAttendance] = useState<Map<string, LocalEntity>>(new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const selectedClass = classes.find((item) => item.id === classId);

  const refresh = useCallback(async (nextClassId = classId, nextDate = date) => {
    if (!nextClassId) { setLearners([]); setAttendance(new Map()); return; }
    const [nextLearners, nextAttendance] = await Promise.all([loadClassLearners(nextClassId), loadAttendance(nextClassId, nextDate)]);
    setLearners(nextLearners);
    setAttendance(nextAttendance);
  }, [classId, date]);

  useEffect(() => { void loadAttendanceClasses().then((rows) => { setClasses(rows); setClassId(rows[0]?.id ?? ""); }); }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const counts = useMemo(() => {
    const result: Record<AttendanceStatus | "Unmarked", number> = { Present: 0, "Absent (Excused)": 0, "Absent (Unexcused)": 0, Late: 0, Unmarked: 0 };
    for (const learner of learners) {
      const status = attendance.get(attendanceKey(learner.id, classId, date))?.status;
      if (typeof status === "string" && ATTENDANCE_STATUSES.includes(status as AttendanceStatus)) result[status as AttendanceStatus] += 1;
      else result.Unmarked += 1;
    }
    return result;
  }, [attendance, classId, date, learners]);

  async function persist(learner: AttendanceLearner, status: AttendanceStatus, note?: string) {
    await saveAttendanceStatus({ learner, classId, date, status, note });
    await refresh();
  }

  async function markAllPresent() {
    setBusy(true); setMessage("");
    try { await markClassPresent(learners, classId, date); await refresh(); setMessage(`All ${learners.length} learners marked present on this device.`); }
    catch { setMessage("Could not save attendance locally. Check device storage and try again."); }
    finally { setBusy(false); }
  }

  async function loadSample() {
    setBusy(true); setMessage("");
    try { await seedSamplePilotRoster(); const rows = await loadAttendanceClasses(); setClasses(rows); setClassId("pilot-class-grade-4-a"); setMessage("Sample pilot roster loaded: 45 learners."); }
    catch { setMessage("Could not load the sample roster on this device."); }
    finally { setBusy(false); }
  }

  return <main className="attendance-shell">
    <div className="page-heading attendance-heading"><span className="eyebrow">Workflow A · Daily roll call</span><h1>Attendance register</h1><p>Mark the whole class present, then tap exceptions. Changes save on this device immediately.</p></div>
    <section className="attendance-controls" aria-label="Class and date">
      <label>Class<select value={classId} onChange={(event) => setClassId(event.target.value)} disabled={!classes.length}><option value="">Select a class</option>{classes.map((item) => <option key={item.id} value={item.id}>Grade {item.grade_level}{item.section_name ? ` · ${item.section_name}` : ""}</option>)}</select></label>
      <label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      {selectedClass?.is_transition_grade && <span className="transition-badge">Transition Grade</span>}
      <button className="button-primary mark-all-button" type="button" onClick={() => void markAllPresent()} disabled={!learners.length || busy}>✓ &nbsp; Mark All Present</button>
    </section>
    {learners.length > 0 && <section className="attendance-summary" aria-label="Roll call summary">{([["Present", "Present"], ["Absent (Excused)", "Absent Excused"], ["Absent (Unexcused)", "Absent Unexcused"], ["Late", "Late"], ["Unmarked", "Unmarked"]] as const).map(([key, label]) => <div className="summary-tile" key={key}><span>{label}</span><strong>{counts[key]}</strong></div>)}</section>}
    {!classes.length ? <section className="attendance-empty"><h2>No class roster on this device yet</h2><p>Load a local 45-learner pilot roster to try roll call offline.</p><button className="button-primary" type="button" onClick={() => void loadSample()} disabled={busy}>Load Sample Pilot Roster (45 Learners)</button></section>
      : !learners.length ? <section className="attendance-empty"><h2>No enrolled learners found</h2><p>Choose another class or load the pilot roster.</p><button className="button-secondary" type="button" onClick={() => void loadSample()} disabled={busy}>Load Sample Pilot Roster (45 Learners)</button></section>
      : <section className="learner-list" aria-label="Learners">{learners.map((learner) => {
        const record = attendance.get(attendanceKey(learner.id, classId, date));
        const current = typeof record?.status === "string" && ATTENDANCE_STATUSES.includes(record.status as AttendanceStatus) ? record.status as AttendanceStatus : undefined;
        return <article className="learner-card" key={learner.id}>
          <div className="learner-heading"><div><h2>{learner.first_name} {learner.last_name}</h2><span>{learner.learner_number}</span></div><span className={current ? "learner-state" : "learner-state learner-state-unmarked"}>{current ? shortLabel[current] : "Unmarked"}</span></div>
          <div className="status-options" aria-label={`Attendance for ${learner.first_name} ${learner.last_name}`}>{ATTENDANCE_STATUSES.map((status) => <button key={status} type="button" className={`status-choice ${current === status ? `status-${status === "Present" ? "present" : status === "Late" ? "late" : status === "Absent (Excused)" ? "excused" : "unexcused"} is-selected` : ""}`} aria-pressed={current === status} onClick={() => void persist(learner, status)}>{shortLabel[status]}</button>)}</div>
          {(current === "Absent (Excused)" || current === "Absent (Unexcused)" || current === "Late") && <label className="note-label">Reason or note<input key={`${learner.id}-${date}-${record?.id ?? "new"}-${String(record?.note ?? "")}`} defaultValue={typeof record?.note === "string" ? record.note : ""} maxLength={120} placeholder="Optional short note" onBlur={(event) => { if (current) void persist(learner, current, event.currentTarget.value); }} /></label>}
        </article>;
      })}</section>}
    <p className="attendance-feedback" aria-live="polite">{message}</p>
  </main>;
}
