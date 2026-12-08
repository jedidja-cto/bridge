import { describe,expect,it,vi,afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
function token(role:string){const payload=btoa(JSON.stringify({role,sponsor_id:"sponsor-1"})).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");return "eyJhbGciOiJub25lIn0."+payload+".signature";}
describe("privacy-safe sponsor metrics API",()=>{
 afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
 it("returns only aggregated, pseudonymized cohort fields",async()=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.supabase.co");vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY","anon");
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(new Response("{}",{status:200})).mockResolvedValueOnce(new Response(JSON.stringify([{school_name:"Pilot School",academic_year:2026,grade_level:4,learner_count:10,average_term_score:63,average_attendance_rate:91,on_track_count:5,borderline_review_count:3,at_risk_count:2,intervention_completion_rate:75,learner_id:"raw-id",first_name:"Raw",date_of_birth:"2015-01-01"}]),{status:200})));
  const response=await GET(new NextRequest("http://localhost/api/v1/sponsor-metrics",{headers:{authorization:"Bearer "+token("sponsor_admin")}}));const body=await response.json() as {metrics:Record<string,unknown>[]};
  expect(response.status).toBe(200);expect(body.metrics[0]).toMatchObject({learner_count:10,intervention_completion_rate:75});expect(JSON.stringify(body)).not.toMatch(/learner_id|first_name|date_of_birth|raw-id/);
 });
 it("rejects a verified non-sponsor role before querying aggregate data",async()=>{
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL","https://example.supabase.co");vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY","anon");const fetchMock=vi.fn().mockResolvedValue(new Response("{}",{status:200}));vi.stubGlobal("fetch",fetchMock);
  const response=await GET(new NextRequest("http://localhost/api/v1/sponsor-metrics",{headers:{authorization:"Bearer "+token("teacher")}}));expect(response.status).toBe(403);expect(fetchMock).toHaveBeenCalledTimes(1);
 });
});
