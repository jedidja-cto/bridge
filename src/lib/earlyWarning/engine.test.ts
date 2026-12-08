import { describe,expect,it } from "vitest";
import { deduplicateCandidates,evaluateLearnerRisk,isOverdueEscalation,type LearnerObservation } from "./engine";
import { aggregatePrincipalDashboard,sanitizeSponsorMetrics } from "./dashboard";
const base: LearnerObservation={learner_id:"l",school_id:"s",term_id:"t",grade_level:4,is_transition_grade:true,attendance:[],subjects:[]};
describe("early-warning rules",()=>{
 it("flags three or more consecutive unexcused attendance records",()=>{
  const result=evaluateLearnerRisk({...base,attendance:["2026-05-04","2026-05-05","2026-05-06"].map((date)=>({date,status:"Absent (Unexcused)"}))});
  expect(result).toContainEqual(expect.objectContaining({severity:"High",category:"Attendance Truancy"}));
  expect(evaluateLearnerRisk({...base,attendance:["2026-05-04","2026-05-05","2026-05-06","2026-05-07","2026-05-08"].map((date)=>({date,status:"Absent (Unexcused)"}))})[0]?.severity).toBe("Critical");
 });
 it("flags term attendance below 90 percent and subject averages below 40 percent",()=>{
  const result=evaluateLearnerRisk({...base,attendance:[...Array.from({length:10},(_,i)=>({date:"2026-05-"+String(i+1).padStart(2,"0"),status:i<8?"Present":"Absent (Excused)"}))],subjects:[{subject_id:"math",subject_name:"Math",average:39.99}]});
  expect(result.map((r)=>r.category)).toContain("Chronic Absenteeism");
  expect(result).toContainEqual(expect.objectContaining({category:"Academic Failure",severity:"High"}));
 });
 it.each([1,4,8,10])("flags the 35–42 review band at transition Grade %s",grade=>{
  const result=evaluateLearnerRisk({...base,grade_level:grade,is_transition_grade:true,subjects:[{subject_id:"s",subject_name:"English",average:42}]});
  expect(result).toContainEqual(expect.objectContaining({category:"Transition Zone Failure",severity:"Moderate"}));
  const lower=evaluateLearnerRisk({...base,grade_level:grade,is_transition_grade:true,subjects:[{subject_id:"s",subject_name:"English",average:35}]});expect(lower).toContainEqual(expect.objectContaining({category:"Transition Zone Failure"}));
 });
 it("deduplicates learner, term and category combinations",()=>{
  const candidate=evaluateLearnerRisk({...base,subjects:[{subject_id:"a",subject_name:"A",average:35},{subject_id:"b",subject_name:"B",average:38}]});
  expect(deduplicateCandidates(candidate).filter((r)=>r.category==="Transition Zone Failure")).toHaveLength(1);
 });
 it("isolates unresolved High/Critical flags older than seven days",()=>{
  const now=new Date("2026-12-08T12:00:00Z");
  expect(isOverdueEscalation({severity:"High",flagged_at:"2026-11-30T11:59:59Z"},now)).toBe(true);
  expect(isOverdueEscalation({severity:"Critical",flagged_at:"2026-12-01T12:00:00Z"},now)).toBe(false);
  expect(isOverdueEscalation({severity:"High",flagged_at:"2026-11-01T00:00:00Z",resolved_at:"2026-11-02"},now)).toBe(false);
 });
 it("aggregates principal metrics by school and latest term only",()=>{
  const result=aggregatePrincipalDashboard({schoolId:"s",today:"2026-12-08",currentTermId:"t2",attendance:[{school_id:"s",attendance_date:"2026-12-08",status:"Present"},{school_id:"s",attendance_date:"2026-12-08",status:"Absent (Excused)"},{school_id:"other",attendance_date:"2026-12-08",status:"Present"}],readiness:[{school_id:"s",term_id:"t1",promotion_readiness:"At Risk"},{school_id:"s",term_id:"t2",promotion_readiness:"On Track"}],transitionFlags:[{school_id:"s",grade_level:4,is_transition_grade:true}],escalations:[{severity:"High",flagged_at:"2026-11-01T00:00:00Z"}],now:new Date("2026-12-08T00:00:00Z")});
  expect(result.daily_attendance_rate).toBe(50);expect(result.readiness).toEqual({on_track:1,borderline_review:0,at_risk:0});expect(result.transition_hotspots).toEqual([{grade:4,count:1}]);expect(result.escalation_count).toBe(1);
 });
 it("whitelists aggregated sponsor fields and strips learner PII",()=>{
  const safe=sanitizeSponsorMetrics([{school_name:"School A",academic_year:2026,grade_level:4,learner_count:12,average_term_score:64,average_attendance_rate:91,on_track_count:6,borderline_review_count:3,at_risk_count:3,intervention_completion_rate:50,learner_id:"private-id",first_name:"Ada",last_name:"Private",date_of_birth:"2015-01-01",learner_id_ext:"external"}]);
  expect(safe).toHaveLength(1);expect(JSON.stringify(safe)).not.toMatch(/learner_id|first_name|last_name|date_of_birth|private-id|external/);
 });
});
