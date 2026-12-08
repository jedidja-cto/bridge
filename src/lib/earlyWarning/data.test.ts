import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { db,type LocalEntity } from "@/lib/db/bridgeDexie";
import { loadActiveRiskFlags,evaluateTermRisks,saveIntervention } from "./data";
const time="2026-12-08T10:00:00.000Z";
function row(id:string,table_name:LocalEntity["table_name"],fields:Record<string,unknown>):LocalEntity{return {id,table_name,sync_version:1,client_mutation_id:"test-mutation",created_at:time,updated_at:time,deleted_at:null,...fields};}
async function clear(){await db.transaction("rw",db.entities,db.outbox_mutations,async()=>{await db.entities.clear();await db.outbox_mutations.clear();});}
describe("early-warning local data",()=>{
 beforeEach(async()=>{await db.open();await clear();});
 afterEach(async()=>{vi.unstubAllGlobals();Object.defineProperty(navigator,"onLine",{configurable:true,value:true});await db.close();});
 it("writes generated flags once and creates no duplicate outbox update on a repeat run",async()=>{
  const fixture:LocalEntity[]=[
   row("term","academic_terms",{school_id:"school",academic_year:2026,term_number:4,starts_on:"2026-12-01",ends_on:"2026-12-31"}),
   row("class","classes",{school_id:"school",grade_level:4,section_name:"A",academic_year:2026,is_transition_grade:true}),
   row("learner","learners",{school_id:"school",learner_number:"L-1",first_name:"Test",last_name:"Learner"}),
   row("enrollment","class_enrollments",{school_id:"school",class_id:"class",learner_id:"learner",withdrawn_on:null}),
   ...[1,2,3].map((n)=>row("att-"+n,"attendance_records",{school_id:"school",class_id:"class",learner_id:"learner",attendance_date:"2026-12-0"+n,status:"Absent (Unexcused)"})),
  ];
  await db.entities.bulkPut(fixture);
  const first=await evaluateTermRisks("term");const outboxAfterFirst=await db.outbox_mutations.count();const second=await evaluateTermRisks("term");
  expect(first).toHaveLength(2);expect(second).toHaveLength(2);
  expect(await db.entities.where("table_name").equals("risk_flags").count()).toBe(2);
  expect(await db.outbox_mutations.count()).toBe(outboxAfterFirst);
 });
 it("logs support intervention atomically to entities and outbox while offline",async()=>{
  Object.defineProperty(navigator,"onLine",{configurable:true,value:false});
  await saveIntervention({school_id:"school",learner_id:"learner",risk_flag_id:"flag",intervention_type:"Parent Outreach",target_review_date:"2026-12-15",pre_intervention_score:38,post_intervention_score:null,status:"in_progress",notes:"Escalated: urgent review"});
  expect(await db.entities.where("table_name").equals("support_interventions").count()).toBe(1);
  const saved=(await db.entities.where("table_name").equals("support_interventions").first());
  expect(saved).toMatchObject({status:"in_progress",notes:"Escalated: urgent review",pre_intervention_score:38});
  expect(await db.outbox_mutations.where("table_name").equals("support_interventions").count()).toBe(1);
  expect((await db.outbox_mutations.where("table_name").equals("support_interventions").first())?.payload.id).toBe(saved?.id);
 });
 it("rolls back an intervention entity if its outbox envelope cannot be written",async()=>{
  const original=db.outbox_mutations.add.bind(db.outbox_mutations);let fail=true;
  db.outbox_mutations.add=((...args:Parameters<typeof db.outbox_mutations.add>)=>{if(fail){fail=false;return Promise.reject(new Error("outbox failed"));}return original(...args);}) as typeof db.outbox_mutations.add;
  await expect(saveIntervention({school_id:"school",learner_id:"learner",risk_flag_id:"flag",intervention_type:"Exam Prep",target_review_date:"2026-12-15",pre_intervention_score:null,post_intervention_score:null,status:"in_progress",notes:"Plan"})).rejects.toThrow("outbox failed");
  expect(await db.entities.where("table_name").equals("support_interventions").count()).toBe(0);expect(await db.outbox_mutations.count()).toBe(0);
 });
 it("persists local flags and interventions without network access while offline",async()=>{
  Object.defineProperty(navigator,"onLine",{configurable:true,value:false});const fetchMock=vi.fn();vi.stubGlobal("fetch",fetchMock);
  await db.entities.put(row("term","academic_terms",{school_id:"school",academic_year:2026,term_number:1,starts_on:"2026-01-01",ends_on:"2026-03-31"}));
  await expect(evaluateTermRisks("term")).resolves.toEqual([]);
  await saveIntervention({school_id:"school",learner_id:"learner",risk_flag_id:"flag",intervention_type:"Peer Study",target_review_date:"2026-03-01",pre_intervention_score:null,post_intervention_score:null,status:"in_progress",notes:"Offline plan"});
  expect(fetchMock).not.toHaveBeenCalled();expect(await db.outbox_mutations.where("status").equals("pending").count()).toBe(1);
 });
});
