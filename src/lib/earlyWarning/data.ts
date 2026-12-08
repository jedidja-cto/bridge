import { db, type LocalEntity } from "@/lib/db/bridgeDexie";
import { localMutations } from "@/lib/db/mutationInterceptor";
import { deduplicateCandidates, evaluateLearnerRisk, type ExistingRiskFlag, type RiskCandidate, type RiskCategory, type RiskSeverity } from "./engine";
const active=(row:LocalEntity)=>!row.deleted_at;
async function rows(table:string):Promise<LocalEntity[]>{return (await db.entities.where("table_name").equals(table).toArray()).filter(active);}
export async function evaluateTermRisks(termId:string):Promise<ExistingRiskFlag[]> {
 const [terms,classes,learners,enrollments,attendance,assessments,scores,reports,flags,subjects]=await Promise.all([rows("academic_terms"),rows("classes"),rows("learners"),rows("class_enrollments"),rows("attendance_records"),rows("assessments"),rows("assessment_scores"),rows("term_reports"),rows("risk_flags"),rows("subjects")]);
 const term=terms.find((r)=>r.id===termId);if(!term)return [];const subjectById=new Map(subjects.map((r)=>[r.id,r]));
 const classById=new Map(classes.map((r)=>[r.id,r]));const learnerById=new Map(learners.map((r)=>[r.id,r]));const assessById=new Map(assessments.filter((r)=>r.term_id===termId).map((r)=>[r.id,r]));
 const scoresByLearner=new Map<string,Map<string,{raw:number;max:number}>>();
 for(const score of scores){const assessment=assessById.get(String(score.assessment_id));if(!assessment)continue;const learnerId=String(score.learner_id);const subjectId=String(assessment.subject_id);const map=scoresByLearner.get(learnerId)??new Map();const prev=map.get(subjectId)??{raw:0,max:0};prev.raw+=Number(score.raw_score);prev.max+=Number(assessment.max_score);map.set(subjectId,prev);scoresByLearner.set(learnerId,map);}
 const classForLearner=new Map<string,LocalEntity>();for(const enrollment of enrollments){if(enrollment.deleted_at||enrollment.withdrawn_on)continue;const classRow=classById.get(String(enrollment.class_id));if(classRow&&!classForLearner.has(String(enrollment.learner_id)))classForLearner.set(String(enrollment.learner_id),classRow);}
 const candidates:RiskCandidate[]=[];
 for(const [learnerId,learner] of learnerById){const classRow=classForLearner.get(learnerId);if(!classRow)continue;const termAttendance=attendance.filter((r)=>r.learner_id===learnerId&&r.class_id===classRow.id&&String(r.attendance_date)>=String(term.starts_on)&&String(r.attendance_date)<=String(term.ends_on)).map((r)=>({date:String(r.attendance_date),status:String(r.status)}));
  const subjectMap=scoresByLearner.get(learnerId)??new Map();const subjects=[...subjectMap].flatMap(([subjectId,score])=>{if(!score.max)return [];const subject=subjectById.get(subjectId);return [{subject_id:subjectId,subject_name:String(subject?.name??subject?.code??"Subject"),average:score.raw/score.max*100}];});
  candidates.push(...evaluateLearnerRisk({learner_id:learnerId,school_id:String(learner.school_id??classRow.school_id??""),term_id:termId,grade_level:Number(classRow.grade_level),is_transition_grade:Boolean(classRow.is_transition_grade??[1,4,8,10].includes(Number(classRow.grade_level))),attendance:termAttendance,subjects}));
 }
 // Term report snapshots may contain final subject/overall averages; only use report average when no task detail exists.
 for(const report of reports){if(report.term_id!==termId||!report.learner_id||scoresByLearner.has(String(report.learner_id)))continue;const classRow=classForLearner.get(String(report.learner_id));if(!classRow||typeof report.term_average!=="number")continue;const learner=learnerById.get(String(report.learner_id));if(!learner)continue;candidates.push(...evaluateLearnerRisk({learner_id:String(report.learner_id),school_id:String(learner.school_id??""),term_id:termId,grade_level:Number(classRow.grade_level),is_transition_grade:Boolean(classRow.is_transition_grade),attendance:[],subjects:[{subject_id:"term-average",subject_name:"Term average",average:report.term_average}]}));}
 const unique=deduplicateCandidates(candidates);const activeFlags=flags.filter((f)=>f.term_id===termId&&!f.resolved_at) as unknown as ExistingRiskFlag[];
 const out:ExistingRiskFlag[]=[];
 await db.transaction("rw",db.entities,db.outbox_mutations,async()=>{
  for(const candidate of unique){const existing=activeFlags.find((f)=>f.learner_id===candidate.learner_id&&f.term_id===candidate.term_id&&f.category===candidate.category);
   if(existing&&existing.severity===candidate.severity&&existing.details===candidate.details){out.push(existing);continue;}
   const payload={school_id:candidate.school_id,learner_id:candidate.learner_id,term_id:candidate.term_id,severity:candidate.severity,category:candidate.category,details:candidate.details,flagged_at:existing?.flagged_at??new Date().toISOString()};
   const saved=existing?await localMutations.update("risk_flags",existing.id,payload):await localMutations.create("risk_flags",payload);out.push(saved as unknown as ExistingRiskFlag);
  }
  const activeIds=new Set(unique.map((c)=>`${c.learner_id}\u0000${c.term_id}\u0000${c.category}`));const retained=new Set<string>();
  for(const flag of activeFlags){const key=`${flag.learner_id}\u0000${flag.term_id}\u0000${flag.category}`;if(activeIds.has(key)){if(retained.has(key))await localMutations.update("risk_flags",flag.id,{resolved_at:new Date().toISOString()});else retained.add(key);}else if(typeof flag.details==="string"&&flag.details.startsWith("Rule engine:"))await localMutations.update("risk_flags",flag.id,{resolved_at:new Date().toISOString()});}
 });
 return out;
}
export async function loadActiveRiskFlags():Promise<Array<ExistingRiskFlag&{learner_name:string;learner_number:string;grade_level:number;is_transition_grade:boolean}>> {
 const [flags,learners,classes,enrollments]=await Promise.all([rows("risk_flags"),rows("learners"),rows("classes"),rows("class_enrollments")]);const learnerById=new Map(learners.map((r)=>[r.id,r]));const classesById=new Map(classes.map((r)=>[r.id,r]));const classByLearner=new Map<string,LocalEntity>();for(const e of enrollments){if(e.withdrawn_on)continue;const c=classesById.get(String(e.class_id));if(c&&!classByLearner.has(String(e.learner_id)))classByLearner.set(String(e.learner_id),c);}
 return flags.filter((r)=>!r.resolved_at).map((r)=>{const learner=learnerById.get(String(r.learner_id));const c=classByLearner.get(String(r.learner_id));return {...r,learner_name:learner?`${String(learner.first_name??"")} ${String(learner.last_name??"")}`.trim():"Learner",learner_number:String(learner?.learner_number??""),grade_level:Number(c?.grade_level??0),is_transition_grade:Boolean(c?.is_transition_grade??[1,4,8,10].includes(Number(c?.grade_level))),flagged_at:String(r.flagged_at??r.created_at),severity:String(r.severity) as RiskSeverity,category:String(r.category) as RiskCategory} as unknown as ExistingRiskFlag&{learner_name:string;learner_number:string;grade_level:number;is_transition_grade:boolean};}).sort((a,b)=>severitySort(String(a.severity),String(b.severity))||Number(b.is_transition_grade)-Number(a.is_transition_grade)||Date.parse(b.flagged_at)-Date.parse(a.flagged_at));
}
function severitySort(a:string,b:string):number{const order:Record<string,number>={Critical:3,High:2,Moderate:1};return (order[b]??0)-(order[a]??0);}
export async function saveIntervention(input:{school_id:string;learner_id:string;risk_flag_id:string;intervention_type:string;target_review_date:string;pre_intervention_score:number|null;post_intervention_score:number|null;status:"in_progress"|"completed";notes:string;id?:string}):Promise<LocalEntity>{
 for(const score of [input.pre_intervention_score,input.post_intervention_score])if(score!==null&&(!Number.isFinite(score)||score<0||score>100))throw new RangeError("Intervention scores must be percentages from 0 to 100.");
 const existing=input.id?await db.entities.get(input.id):undefined;const {id,...payload}=input;return existing?localMutations.update("support_interventions",existing.id,payload):localMutations.create("support_interventions",payload);
}
export async function loadPrincipalSnapshot(schoolId:string,today:string){
 const [attendance,reports,classes,flags,terms,learners,enrollments]=await Promise.all([rows("attendance_records"),rows("term_reports"),rows("classes"),rows("risk_flags"),rows("academic_terms"),rows("learners"),rows("class_enrollments")]);
 const currentTerm=terms.filter((r)=>r.school_id===schoolId).sort((a,b)=>Number(b.academic_year)-Number(a.academic_year)||Number(b.term_number)-Number(a.term_number))[0];
 const learnerById=new Map(learners.map((r)=>[r.id,r]));const classById=new Map(classes.map((r)=>[r.id,r]));const classByLearner=new Map<string,LocalEntity>();for(const enrollment of enrollments){if(enrollment.withdrawn_on)continue;const c=classById.get(String(enrollment.class_id));if(c&&c.school_id===schoolId&&!classByLearner.has(String(enrollment.learner_id)))classByLearner.set(String(enrollment.learner_id),c);}
 const mappedReports=reports.filter((r)=>r.school_id===schoolId&&(!currentTerm||r.term_id===currentTerm.id)).map((r)=>({school_id:String(r.school_id),term_id:String(r.term_id),promotion_readiness:String(r.promotion_readiness??"")}));
 const transitionFlags=flags.flatMap((r)=>{const learner=learnerById.get(String(r.learner_id));const classRow=classByLearner.get(String(r.learner_id));const grade=Number(classRow?.grade_level??0);return learner?.school_id===schoolId&&classRow?[{school_id:schoolId,grade_level:grade,is_transition_grade:Boolean(classRow.is_transition_grade??[1,4,8,10].includes(grade)),resolved_at:typeof r.resolved_at==="string"?r.resolved_at:null}]:[];});
 const escalationFlags=flags.filter((r)=>r.school_id===schoolId).map((r)=>({severity:String(r.severity),resolved_at:typeof r.resolved_at==="string"?r.resolved_at:null,flagged_at:String(r.flagged_at??r.created_at)}));
 const {aggregatePrincipalDashboard}=await import("./dashboard");
 return aggregatePrincipalDashboard({schoolId,today,attendance:attendance.map((r)=>({school_id:String(r.school_id),attendance_date:String(r.attendance_date),status:String(r.status)})),readiness:mappedReports,transitionFlags,escalations:escalationFlags,currentTermId:currentTerm?.id});
}
export async function loadEscalationQueue(schoolId:string,now:Date=new Date()):Promise<Array<ExistingRiskFlag&{learner_name:string;learner_number:string;grade_level:number;is_transition_grade:boolean}>>{
 const {isOverdueEscalation}=await import("./engine");const flags=await loadActiveRiskFlags();return flags.filter((f)=>f.school_id===schoolId&&isOverdueEscalation({severity:String(f.severity),flagged_at:f.flagged_at,resolved_at:f.resolved_at},now)) as Array<ExistingRiskFlag&{learner_name:string;learner_number:string;grade_level:number;is_transition_grade:boolean}>;
}
export interface PrincipalMetrics {daily_attendance_rate:number|null;readiness:{on_track:number;borderline_review:number;at_risk:number};transition_hotspots:Array<{grade:number;count:number}>;escalation_count:number}
