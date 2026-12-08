import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db/bridgeDexie";
import { createAssessment, exportCsv, saveAssessmentScore, saveTermReport, type CassAssessment, type CassLearner } from "./data";

const learner:CassLearner={id:"learner-1",school_id:"school-1",learner_number:"L,1",first_name:"Ava",last_name:"Test"};
const assessment:CassAssessment={id:"assessment-1",title:"Quiz",category:"Topic Test",max_score:10,subject_id:"subject-1",term_id:"term-1",class_id:"class-1"};
async function clear(){await db.transaction("rw",db.entities,db.outbox_mutations,async()=>{await db.entities.clear();await db.outbox_mutations.clear();});}
describe("CASS local persistence",()=>{
 beforeEach(async()=>{await db.open();await clear();});afterEach(async()=>{await db.close();});
 it("writes assessments, marks and term reports to entities with matching pending outbox mutations",async()=>{
  const made=await createAssessment({school_id:"school-1",class_id:"class-1",subject_id:"subject-1",term_id:"term-1",title:"  Quiz  ",assessment_type:"Topic Test",max_score:10});
  await saveAssessmentScore({assessment,learner,raw_score:8});
  await saveTermReport({school_id:"school-1",learner_id:learner.id,term_id:"term-1",term_average:80,cass_average:80,exam_average:null,attendance_rate:95,promotion_readiness:"On Track"});
  const entities=await db.entities.toArray(),outbox=await db.outbox_mutations.where("status").equals("pending").toArray();
  expect(made.title).toBe("Quiz");expect(entities.map((e)=>e.table_name).sort()).toEqual(["assessment_scores","assessments","term_reports"]);
  expect(outbox).toHaveLength(3);expect(outbox.every((m)=>entities.some((e)=>e.id===m.record_id&&e.client_mutation_id===m.client_mutation_id))).toBe(true);
 });
 it("keeps the entity write and outbox envelope atomic when envelope insertion fails",async()=>{
  const original=db.outbox_mutations.add.bind(db.outbox_mutations);let fail=true;
  db.outbox_mutations.add=((...args:Parameters<typeof db.outbox_mutations.add>)=>{if(fail){fail=false;return Promise.reject(new Error("outbox failed"));}return original(...args);}) as typeof db.outbox_mutations.add;
  await expect(createAssessment({school_id:"school-1",class_id:"class-1",subject_id:"subject-1",term_id:"term-1",title:"Test",assessment_type:"Class Activity",max_score:20})).rejects.toThrow("outbox failed");
  expect(await db.entities.count()).toBe(0);expect(await db.outbox_mutations.count()).toBe(0);
 });
 it("escapes CSV delimiters, quotes and line breaks",()=>{expect(exportCsv(["Name","Comment"],[["Ava, Test","Said \"good\"\nwork"]])).toBe('Name,Comment\r\n"Ava, Test","Said ""good""\nwork"');});
});
