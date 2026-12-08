export type RiskSeverity = "Moderate" | "High" | "Critical";
export type RiskCategory = "Attendance Truancy" | "Chronic Absenteeism" | "Academic Failure" | "Transition Zone Failure";
export interface AttendanceObservation { date: string; status: string }
export interface SubjectObservation { subject_id: string; subject_name: string; average: number }
export interface LearnerObservation {
  learner_id: string; school_id: string; term_id: string; grade_level: number; is_transition_grade: boolean;
  attendance: AttendanceObservation[]; subjects: SubjectObservation[];
}
export interface RiskCandidate { learner_id: string; school_id: string; term_id: string; severity: RiskSeverity; category: RiskCategory; details: string }
const rank: Record<RiskSeverity, number> = { Moderate: 1, High: 2, Critical: 3 };
function highest(a: RiskSeverity, b: RiskSeverity): RiskSeverity { return rank[a] >= rank[b] ? a : b; }
function previousSchoolDay(date:string):string {
  const value=new Date(date+"T00:00:00Z");value.setUTCDate(value.getUTCDate()-1);
  while(value.getUTCDay()===0||value.getUTCDay()===6)value.setUTCDate(value.getUTCDate()-1);
  return value.toISOString().slice(0,10);
}
function consecutiveUnexcusedDays(records: readonly AttendanceObservation[]): number {
  const sorted = [...records].sort((a,b)=>b.date.localeCompare(a.date));
  let total=0,previous="";
  for(const row of sorted){
    if(row.status!=="Absent (Unexcused)")break;
    if(previous&&row.date===previous)continue;
    if(previous&&row.date!==previousSchoolDay(previous))break;
    total+=1;previous=row.date;
  }
  return total;
}
export function evaluateLearnerRisk(input: LearnerObservation): RiskCandidate[] {
  const candidates: RiskCandidate[]=[];
  const add=(severity:RiskSeverity,category:RiskCategory,details:string)=>candidates.push({learner_id:input.learner_id,school_id:input.school_id,term_id:input.term_id,severity,category,details:`Rule engine: ${details}`});
  const unexcused=consecutiveUnexcusedDays(input.attendance);
  if(unexcused>=3)add(unexcused>=5?"Critical":"High","Attendance Truancy",`${unexcused} consecutive recorded attendance days absent without excuse.`);
  if(input.attendance.length){const attended=input.attendance.filter((r)=>r.status==="Present"||r.status==="Late").length;const rate=attended/input.attendance.length*100;if(rate<90)add(rate<75?"High":"Moderate","Chronic Absenteeism",`Term attendance ${rate.toFixed(1)}%, below 90%.`);}
  for(const subject of input.subjects){const average=subject.average;if(!Number.isFinite(average)||average<0||average>100)continue;
    if(average<40)add(average<30?"Critical":"High","Academic Failure",`${subject.subject_name} average ${average.toFixed(1)}% (U).`);
    const borderline=input.is_transition_grade?average>=35&&average<=42:average>=35&&average<40;
    if(borderline){const severity:RiskSeverity=input.is_transition_grade?(average<40?"High":"Moderate"):"Moderate";add(severity,input.is_transition_grade?"Transition Zone Failure":"Academic Failure",`${subject.subject_name} average ${average.toFixed(1)}% is in the condonation review margin for Grade ${input.grade_level}.`);}
  }
  return candidates;
}
export interface ExistingRiskFlag extends RiskCandidate { id: string; resolved_at?: string|null; flagged_at: string }
export function isActiveRisk(flag: Pick<ExistingRiskFlag,"resolved_at">): boolean { return !flag.resolved_at; }
export function deduplicateCandidates(candidates:readonly RiskCandidate[]):RiskCandidate[]{
 const map=new Map<string,RiskCandidate>();for(const candidate of candidates){const key=`${candidate.learner_id}\u0000${candidate.term_id}\u0000${candidate.category}`;const prior=map.get(key);map.set(key,prior?{...prior,severity:highest(prior.severity,candidate.severity),details:`${prior.details} ${candidate.details.replace("Rule engine: ","")}`}:candidate);}return [...map.values()];
}
export interface EscalationFlag { severity:string; resolved_at?:string|null; flagged_at:string }
export function isOverdueEscalation(flag:EscalationFlag,now:Date=new Date()):boolean {
 if(flag.resolved_at||!(flag.severity==="High"||flag.severity==="Critical"))return false;
 const elapsed=now.getTime()-new Date(flag.flagged_at).getTime();return Number.isFinite(elapsed)&&elapsed>7*24*60*60*1000;
}
export function severityOrder(severity:string):number{return severity==="Critical"?3:severity==="High"?2:severity==="Moderate"?1:0;}
