export type BridgeRole="teacher"|"principal"|"regional_officer"|"sponsor_admin";
export interface BridgeSession { role:BridgeRole; school_id:string|null; sponsor_id:string|null }
const roles:readonly string[]=["teacher","principal","regional_officer","sponsor_admin"];
export function sessionFromToken(token:string):BridgeSession|null {
 try{const payload=token.split(".")[1];if(!payload)return null;const json=atob(payload.replaceAll("-","+").replaceAll("_","/").padEnd(Math.ceil(payload.length/4)*4,"="));const claims=JSON.parse(json) as Record<string,unknown>;if(typeof claims.role!=="string"||!roles.includes(claims.role))return null;return {role:claims.role as BridgeRole,school_id:typeof claims.school_id==="string"?claims.school_id:null,sponsor_id:typeof claims.sponsor_id==="string"?claims.sponsor_id:null};}catch{return null;}
}
export function findBridgeSession(storage:Pick<Storage,"length"|"key"|"getItem">):BridgeSession|null {
 for(let i=0;i<storage.length;i+=1){const key=storage.key(i);if(!key?.startsWith("sb-")||!key.endsWith("-auth-token"))continue;try{const parsed=JSON.parse(storage.getItem(key)??"null") as {access_token?:unknown}|null;if(typeof parsed?.access_token==="string"){const session=sessionFromToken(parsed.access_token);if(session)return session;}}catch{continue;}}
 return null;
}
export function findBridgeAccessToken(storage:Pick<Storage,"length"|"key"|"getItem">):string|null {
 for(let i=0;i<storage.length;i+=1){const key=storage.key(i);if(!key?.startsWith("sb-")||!key.endsWith("-auth-token"))continue;try{const parsed=JSON.parse(storage.getItem(key)??"null") as {access_token?:unknown}|null;if(typeof parsed?.access_token==="string"&&sessionFromToken(parsed.access_token))return parsed.access_token;}catch{continue;}}
 return null;
}
