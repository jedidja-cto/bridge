import { db, type LocalEntity } from "@/lib/db/bridgeDexie";
import { localMutations } from "@/lib/db/mutationInterceptor";
import { finalSubjectMark, percentage, promotionReadiness, symbolForPercent, type AssessmentCategory } from "./engine";

export interface CassClass { id: string; school_id: string; grade_level: number; section_name: string }
export interface CassLearner { id: string; school_id: string; learner_number: string; first_name: string; last_name: string }
export interface CassSubject { id: string; name: string; code: string; grade_level: number }
export interface CassTerm { id: string; academic_year: number; term_number: number }
export interface CassAssessment { id: string; title: string; category: AssessmentCategory; max_score: number; subject_id: string; term_id: string; class_id: string }
export interface ReportRow { learner: CassLearner; cass_average: number | null; exam_average: number | null; term_average: number | null; attendance_rate: number | null; promotion_readiness: ReturnType<typeof promotionReadiness> }
const active = (entity: LocalEntity) => !entity.deleted_at;
const rows = async (table: string) => (await db.entities.where("table_name").equals(table).toArray()).filter(active);
export async function loadCassSetup() {
  const [classes, subjects, terms] = await Promise.all([rows("classes"), rows("subjects"), rows("academic_terms")]);
  return {
    classes: classes.filter((row) => Number(row.grade_level) >= 1 && Number(row.grade_level) <= 12).map((row) => ({ id: row.id, school_id: String(row.school_id ?? ""), grade_level: Number(row.grade_level), section_name: String(row.section_name ?? "A") })).sort((a,b) => a.grade_level-b.grade_level || a.section_name.localeCompare(b.section_name)),
    subjects: subjects.map((row) => ({ id: row.id, code: String(row.code ?? ""), name: String(row.name ?? "Subject"), grade_level: Number(row.grade_level) })).sort((a,b) => a.name.localeCompare(b.name)),
    terms: terms.map((row) => ({ id: row.id, academic_year: Number(row.academic_year), term_number: Number(row.term_number) })).sort((a,b) => b.academic_year-a.academic_year || b.term_number-a.term_number),
  };
}
export async function loadCassLearners(classId: string): Promise<CassLearner[]> {
  const [enrollments, learners] = await Promise.all([rows("class_enrollments"), rows("learners")]);
  const byId = new Map(learners.map((row) => [row.id,row]));
  return enrollments.filter((row) => row.class_id === classId && !row.withdrawn_on).flatMap((row) => {
    const learner=byId.get(String(row.learner_id)); if (!learner) return [];
    return [{id:learner.id,school_id:String(learner.school_id ?? row.school_id ?? ""),learner_number:String(learner.learner_number ?? ""),first_name:String(learner.first_name ?? ""),last_name:String(learner.last_name ?? "")}];
  }).sort((a,b)=>a.last_name.localeCompare(b.last_name)||a.first_name.localeCompare(b.first_name));
}
export async function loadAssessments(classId: string, subjectId: string, termId: string): Promise<CassAssessment[]> {
  return (await rows("assessments")).filter((r)=>r.class_id===classId&&r.subject_id===subjectId&&r.term_id===termId).map((r)=>({id:r.id,title:String(r.title),category:r.assessment_type as AssessmentCategory,max_score:Number(r.max_score),subject_id:String(r.subject_id),term_id:String(r.term_id),class_id:String(r.class_id)})).sort((a,b)=>a.title.localeCompare(b.title));
}
export async function createAssessment(input: { school_id:string; class_id:string; subject_id:string; term_id:string; title:string; assessment_type:AssessmentCategory; max_score:number; due_on?:string }): Promise<LocalEntity> {
  if (!input.title.trim() || !Number.isFinite(input.max_score) || input.max_score<=0) throw new RangeError("Enter a title and a positive maximum score.");
  return localMutations.create("assessments",{...input,title:input.title.trim(),due_on:input.due_on || null});
}
export async function loadAssessmentScores(assessmentId:string):Promise<Map<string,LocalEntity>> { return new Map((await rows("assessment_scores")).filter((r)=>r.assessment_id===assessmentId).map((r)=>[String(r.learner_id),r])); }
export async function saveAssessmentScore(input:{assessment:CassAssessment; learner:CassLearner; raw_score:number; is_competent?:boolean}):Promise<LocalEntity> {
  const score=input.is_competent===undefined?input.raw_score:(input.is_competent?input.assessment.max_score:0);
  percentage({raw_score:score,max_score:input.assessment.max_score});
  const found=(await rows("assessment_scores")).find((r)=>r.assessment_id===input.assessment.id&&r.learner_id===input.learner.id);
  const payload={school_id:input.learner.school_id,assessment_id:input.assessment.id,learner_id:input.learner.id,raw_score:score,is_competent:input.is_competent ?? score>0};
  return found?localMutations.update("assessment_scores",found.id,payload):localMutations.create("assessment_scores",payload);
}
export async function buildTermReports(classId:string,termId:string):Promise<ReportRow[]> {
  const [classRows,learners,assessments,scores,attendance,terms]=await Promise.all([rows("classes"),loadCassLearners(classId),rows("assessments"),rows("assessment_scores"),rows("attendance_records"),rows("academic_terms")]);
  const term=terms.find((r)=>r.id===termId);
  const grade=Number(classRows.find((r)=>r.id===classId)?.grade_level ?? 1);
  const selected=assessments.filter((r)=>r.class_id===classId&&r.term_id===termId);
  return learners.map((learner)=>{
    const finals:number[]=[];
    for(const subjectId of [...new Set(selected.map((r)=>String(r.subject_id)))]) {
      const subjectAssessments=selected.filter((r)=>r.subject_id===subjectId);
      const scored=subjectAssessments.flatMap((assessment)=>{const score=scores.find((s)=>s.assessment_id===assessment.id&&s.learner_id===learner.id);return score?[{assessment,raw:Number(score.raw_score)}]:[];});
      const cassRows=scored.filter((x)=>x.assessment.assessment_type!=="End-of-Term Exam");
      const examRows=scored.filter((x)=>x.assessment.assessment_type==="End-of-Term Exam");
      const mean=(list:typeof scored)=>list.length?list.reduce((sum,x)=>sum+x.raw,0)/list.reduce((sum,x)=>sum+Number(x.assessment.max_score),0)*100:null;
      const weighted=finalSubjectMark(grade,mean(cassRows),mean(examRows));
      if(weighted!==null)finals.push(weighted);
    }
    const term_average=finals.length?finals.reduce((a,b)=>a+b,0)/finals.length:null;
    const attend=attendance.filter((r)=>r.learner_id===learner.id&&r.class_id===classId&&(!term?.starts_on||String(r.attendance_date)>=String(term.starts_on))&&(!term?.ends_on||String(r.attendance_date)<=String(term.ends_on)));
    const attendance_rate=attend.length?attend.filter((r)=>r.status==="Present"||r.status==="Late").length/attend.length*100:null;
    const cassAssessments=selected.filter((r)=>r.assessment_type!=="End-of-Term Exam");
    const examAssessments=selected.filter((r)=>r.assessment_type==="End-of-Term Exam");
    const taskMean=(list:typeof selected)=>{const scoredRows=list.flatMap((assessment)=>{const score=scores.find((s)=>s.assessment_id===assessment.id&&s.learner_id===learner.id);return score?[{raw:Number(score.raw_score),max:Number(assessment.max_score)}]:[];});return scoredRows.length?scoredRows.reduce((sum,row)=>sum+row.raw,0)/scoredRows.reduce((sum,row)=>sum+row.max,0)*100:null;};
    return {learner,cass_average:taskMean(cassAssessments),exam_average:taskMean(examAssessments),term_average,attendance_rate,promotion_readiness:promotionReadiness(grade,term_average)};
  });
}
export async function saveTermReport(input:{school_id:string;learner_id:string;term_id:string;term_average:number|null;cass_average:number|null;exam_average:number|null;attendance_rate:number|null;promotion_readiness:ReportRow["promotion_readiness"]}):Promise<LocalEntity>{
  const existing=(await rows("term_reports")).find((r)=>r.learner_id===input.learner_id&&r.term_id===input.term_id);
  return existing?localMutations.update("term_reports",existing.id,input):localMutations.create("term_reports",input);
}
export function exportCsv(headers:readonly string[], rowsData:readonly (readonly (string|number|null)[])[]):string {
  const cell=(v:string|number|null)=>{const text=String(v??"");return /[",\n\r]/.test(text)?`"${text.replaceAll('"','""')}"`:text;};
  return [headers,...rowsData].map((row)=>row.map(cell).join(",")).join("\r\n");
}
export function markDisplay(score:number,max:number):string{return `${percentage({raw_score:score,max_score:max}).toFixed(1)}% · ${symbolForPercent(percentage({raw_score:score,max_score:max}))}`;}
