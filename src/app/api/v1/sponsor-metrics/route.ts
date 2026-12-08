import { NextRequest, NextResponse } from "next/server";
export const runtime="nodejs";
export async function GET(request:NextRequest){
 const token=request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(!token||!url||!anon)return NextResponse.json({error:"Authentication required"},{status:401});
 const headers={apikey:anon,authorization:`Bearer ${token}`};
 const auth=await fetch(`${url}/auth/v1/user`,{headers,cache:"no-store"});if(!auth.ok)return NextResponse.json({error:"Invalid session"},{status:401});
 let identity:Record<string,unknown>;try{const part=token.split(".")[1];if(!part)throw new Error("missing JWT payload");const encoded=part.replaceAll("-","+").replaceAll("_","/").padEnd(Math.ceil(part.length/4)*4,"=");identity=JSON.parse(atob(encoded)) as Record<string,unknown>;}catch{return NextResponse.json({error:"Invalid session"},{status:401});}
 if(identity.role!=="sponsor_admin"||typeof identity.sponsor_id!=="string")return NextResponse.json({error:"Sponsor role required"},{status:403});
 const result=await fetch(`${url}/rest/v1/sponsor_cohort_metrics_view?select=school_name,academic_year,grade_level,learner_count,average_term_score,average_attendance_rate,active_risk_flag_count,on_track_count,borderline_review_count,at_risk_count,intervention_completion_rate`,{headers,cache:"no-store"});
 if(!result.ok)return NextResponse.json({error:"Sponsor metrics unavailable"},{status:result.status===401||result.status===403?result.status:502});
 const body=await result.json() as unknown;if(!Array.isArray(body))return NextResponse.json({error:"Invalid sponsor metrics"},{status:502});
 // Whitelist only aggregate columns. Even unexpected backend columns cannot expose learner data.
 const metrics=body.map((row)=>{const value=row as Record<string,unknown>;return {school_name:value.school_name,academic_year:value.academic_year,grade_level:value.grade_level,learner_count:value.learner_count,average_term_score:value.average_term_score,average_attendance_rate:value.average_attendance_rate,active_risk_flag_count:value.active_risk_flag_count,on_track_count:value.on_track_count,borderline_review_count:value.borderline_review_count,at_risk_count:value.at_risk_count,intervention_completion_rate:value.intervention_completion_rate};});
 return NextResponse.json({metrics},{headers:{"Cache-Control":"no-store"}});
}
