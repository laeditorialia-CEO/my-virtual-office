import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const SERVICE_KEY = secrets.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, {auth:{persistSession:false,autoRefreshToken:false}});
const CALLBACK = SUPABASE_URL + "/functions/v1/mvo-metricool";
const MCP = "https://ai.metricool.com/mcp";
const cors = {"Access-Control-Allow-Origin":"https://laeditorialia-ceo.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, GET, OPTIONS","Vary":"Origin"};
const json=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("");
const sha=async(s:string)=>hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
const b64url=(b:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const random=(n=32)=>{const b=new Uint8Array(n);crypto.getRandomValues(b);return b64url(b.buffer);};
async function vaultPut(secret:string,name:string){const uniqueName=name+"-"+random(8);const {data,error}=await admin.rpc("mvo_metricool_vault_put",{p_secret:secret,p_name:uniqueName,p_description:"Credencial OAuth de Metricool para My Virtual Office"});if(error||!data)throw new Error("No se pudo guardar una credencial cifrada en Supabase Vault: "+(error?.message||"sin identificador"));return data as string;}
async function vaultGet(id:string|null){if(!id)return null;const {data,error}=await admin.rpc("mvo_metricool_vault_get",{p_id:id});if(error)throw new Error("No se pudo recuperar una credencial de Supabase Vault");return data as string|null;}
async function vaultDelete(id:string|null){if(id)await admin.rpc("mvo_metricool_vault_delete",{p_id:id});}
async function userFrom(req:Request){const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token)throw new Error("AUTH_REQUIRED");const {data,error}=await admin.auth.getUser(token);if(error||!data.user)throw new Error("AUTH_INVALID");return data.user;}
async function parseMcp(resp:Response){const raw=await resp.text();if(!resp.ok)throw new Error("Metricool MCP respondió HTTP "+resp.status+": "+raw.slice(0,350));if((resp.headers.get("content-type")||"").includes("text/event-stream")){const data=raw.split("\n").filter(x=>x.startsWith("data:")).map(x=>x.slice(5).trim()).filter(Boolean).pop();if(data)return JSON.parse(data);}return raw?JSON.parse(raw):{};}
async function refresh(row:any){let access=await vaultGet(row.access_token_secret_id);if(row.token_expires_at&&new Date(row.token_expires_at).getTime()>Date.now()+60000)return access!;
 const refreshToken=await vaultGet(row.refresh_token_secret_id);if(!refreshToken)throw new Error("La autorización de Metricool ha caducado. Reconecta la cuenta.");
 const clientSecret=await vaultGet(row.client_secret_id);const form=new URLSearchParams({grant_type:"refresh_token",refresh_token:refreshToken,client_id:row.client_id});
 if(clientSecret)form.set("client_secret",clientSecret);
 const r=await fetch("https://app.metricool.com/oauth/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});
 const t=await r.json().catch(()=>({}));if(!r.ok||!t.access_token)throw new Error("No se pudo renovar el acceso OAuth de Metricool");
 const a=await vaultPut(t.access_token,"mvo-metricool-access-"+row.owner_id);const rr=t.refresh_token?await vaultPut(t.refresh_token,"mvo-metricool-refresh-"+row.owner_id):row.refresh_token_secret_id;
 await admin.from("mvo_metricool_connections").update({access_token_secret_id:a,refresh_token_secret_id:rr,token_expires_at:new Date(Date.now()+Number(t.expires_in||3600)*1000).toISOString(),status:"connected",updated_at:new Date().toISOString()}).eq("owner_id",row.owner_id);
 await vaultDelete(row.access_token_secret_id);if(t.refresh_token)await vaultDelete(row.refresh_token_secret_id);return t.access_token as string;
}
async function mcpRequest(access:string,method:string,params?:Record<string,unknown>,sessionId?:string){const headers:Record<string,string>={"Authorization":"Bearer "+access,"Content-Type":"application/json","Accept":"application/json, text/event-stream","MCP-Protocol-Version":"2025-03-26"};if(sessionId)headers["Mcp-Session-Id"]=sessionId;
 const payload:any={jsonrpc:"2.0",method,params:params||{}};if(!method.startsWith("notifications/"))payload.id=Math.floor(Math.random()*1e9);
 const r=await fetch(MCP,{method:"POST",headers,body:JSON.stringify(payload)});
 const sid=r.headers.get("Mcp-Session-Id")||sessionId;if(r.status===202||r.status===204)return {result:{},sessionId:sid};const result=await parseMcp(r);return {result,sessionId:sid};}
async function callTool(access:string,name:string,args:Record<string,unknown>,sessionId?:string){
 const response=await mcpRequest(access,"tools/call",{name,arguments:args},sessionId);
 const envelope=response.result?.result||{};
 if(envelope.isError)throw new Error("Metricool "+name+": "+JSON.stringify(envelope.content||[]).slice(0,500));
 const parts=(envelope.content||[]).filter((x:any)=>x.type==="text").map((x:any)=>String(x.text||""));
 if(parts.length===1){try{return {data:JSON.parse(parts[0]),sessionId:response.sessionId};}catch{return {data:parts[0],sessionId:response.sessionId};}}
 return {data:envelope,sessionId:response.sessionId};
}
async function readMetricSet(access:string,session:string|undefined,brandId:string,metrics:string[],from:string,to:string){
 try{
  const result=await callTool(access,"getAnalyticsDataByMetrics",{brandId,metrics,from,to},session);
  return {metrics,data:result.data};
 }catch(e){
  return {unavailable:String(e).slice(0,300)};
 }
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method==="GET"){
  const u=new URL(req.url);const code=u.searchParams.get("code")||"";const state=u.searchParams.get("state")||"";const error=u.searchParams.get("error");
  if(error)return new Response("<h2>Conexión de Metricool cancelada</h2><p>Puedes cerrar esta ventana y volver a My Virtual Office.</p>",{headers:{"Content-Type":"text/html; charset=utf-8"}});
  if(!code||!state)return new Response("Faltan parámetros OAuth.",{status:400});
  const stateHash=await sha(state);const {data:row,error:dbErr}=await admin.from("mvo_metricool_connections").select("*").eq("oauth_state_hash",stateHash).eq("status","pending").single();
  if(dbErr||!row||!row.oauth_state_expires_at||new Date(row.oauth_state_expires_at).getTime()<Date.now())return new Response("La solicitud OAuth ha caducado. Vuelve a iniciar la conexión desde MVO.",{status:400});
  try{
   const verifier=await vaultGet(row.pkce_secret_id);const clientSecret=await vaultGet(row.client_secret_id);
   if(!verifier)throw new Error("Falta el verificador PKCE.");
   const form=new URLSearchParams({grant_type:"authorization_code",code,redirect_uri:CALLBACK,client_id:row.client_id,code_verifier:verifier});
   if(clientSecret)form.set("client_secret",clientSecret);
   const tokenResp=await fetch("https://app.metricool.com/oauth/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});
   const tokenData=await tokenResp.json().catch(()=>({}));
   if(!tokenResp.ok||!tokenData.access_token)throw new Error("El intercambio OAuth de Metricool falló (HTTP "+tokenResp.status+").");
   const accessId=await vaultPut(tokenData.access_token,"mvo-metricool-access-"+row.owner_id);
   const refreshId=tokenData.refresh_token?await vaultPut(tokenData.refresh_token,"mvo-metricool-refresh-"+row.owner_id):null;
   await admin.from("mvo_metricool_connections").update({access_token_secret_id:accessId,refresh_token_secret_id:refreshId,pkce_secret_id:null,oauth_state_hash:null,oauth_state_expires_at:null,token_expires_at:new Date(Date.now()+Number(tokenData.expires_in||3600)*1000).toISOString(),status:"connected",last_error:null,updated_at:new Date().toISOString()}).eq("owner_id",row.owner_id);
   await vaultDelete(row.pkce_secret_id);
   await admin.from("activity_logs").insert({owner_id:row.owner_id,actor_type:"system",actor_id:"mvo-metricool",action:"metricool_oauth_connected",entity_type:"integration",entity_id:"metricool",details:{provider:"metricool",scope:"mcp:read mcp:write",published:false}});
   return new Response("<!doctype html><meta name='viewport' content='width=device-width'><title>Metricool conectado</title><style>body{font:16px system-ui;background:#101329;color:#f3f5ff;padding:32px}main{max-width:480px;margin:auto;background:#202647;padding:24px;border-radius:16px}b{color:#76e6a2}</style><main><h2><b>Metricool autorizado</b></h2><p>La cuenta ya está vinculada a My Virtual Office. No se ha publicado ni programado nada.</p><p>Puedes cerrar esta pestaña y volver a la oficina.</p></main>",{headers:{"Content-Type":"text/html; charset=utf-8"}});
  }catch(e){await admin.from("mvo_metricool_connections").update({status:"error",last_error:String(e).slice(0,500)}).eq("owner_id",row.owner_id);return new Response("No se pudo completar OAuth: "+String(e).slice(0,300),{status:502});}
 }
 if(req.method!=="POST")return json(405,{error:"method_not_allowed"});
 let body:any;try{body=await req.json()}catch{return json(400,{error:"invalid_json"})}
 const internalAction=String(body.action||"");
 if(internalAction==="agent_analytics"){
  const bearer=(req.headers.get("Authorization")||"").replace(/^Bearer\\s+/i,"").trim();
  const apiKeyHeader=(req.headers.get("apikey")||"").trim();
  if(bearer!==SERVICE_KEY && apiKeyHeader!==SERVICE_KEY)return json(401,{ok:false,error:"internal_auth_required"});
  const ownerId=String(body.owner_id||"");
  if(!ownerId)return json(400,{ok:false,error:"owner_id_required"});
  const {data:internalRow}=await admin.from("mvo_metricool_connections").select("*").eq("owner_id",ownerId).maybeSingle();
  if(!internalRow||internalRow.status!=="connected")return json(409,{ok:false,error:"metricool_not_connected"});
  try{
   const access=await refresh(internalRow);
   const init=await mcpRequest(access,"initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"my-virtual-office-agent",version:"1.0.0"}});
   const session=init.sessionId;
   await mcpRequest(access,"notifications/initialized",{},session);
   const brandResult=await callTool(access,"getBrandSettings",{},session);
   const brandData=brandResult.data?.data||brandResult.data;
   const brand=Array.isArray(brandData)?brandData.find((x:any)=>String(x.id)==="8732224")||brandData[0]:brandData;
   if(!brand?.id)throw new Error("Metricool no devolvió una marca conectada.");
   const now=new Date(),to=now.toISOString(),from=new Date(now.getTime()-7*86400000).toISOString();
   const metricIds=["IGEV01","IGEV05","IGEV06","IGEV37","IGEV38","IGEV43","IGEV44","IGEV22","IGEV23","IGEV16","IGEV04"];
   const dataResult=await callTool(access,"getAnalyticsDataByMetrics",{brandId:String(brand.id),metrics:metricIds,from,to},session);
   const competitorAnalytics=await readMetricSet(access,session,String(brand.id),["IGCO01","IGCO02","IGCO03","IGCO04","IGCO06","IGCO07","IGCO08","IGCO09","IGCO10","IGCO12"],from,to);
   const competitorPosts=await readMetricSet(access,session,String(brand.id),["IGCP01","IGCP02","IGCP04","IGCP05","IGCP07","IGCP08","IGCP09","IGCP10","IGCP11"],from,to);
   const competitorReels=await readMetricSet(access,session,String(brand.id),["IGCR01","IGCR02","IGCR03","IGCR04","IGCR05","IGCR07","IGCR08","IGCR09","IGCR10"],from,to);
   const audienceBreakdown=await readMetricSet(access,session,String(brand.id),["IGAC02","IGAC03","IGAC05","IGAC06","IGAC07","IGAC08","IGAC09","IGAC10","IGAC11"],from,to);
   let bestTimes:any=null;
   try{const best=await callTool(access,"getBestTimeToPostByNetwork",{brandId:String(brand.id),fromDate:from,toDate:to,socialNetwork:"instagram",timezone:brand.timezone||"Europe/Madrid"},session);bestTimes=best.data;}catch(e){bestTimes={unavailable:String(e).slice(0,240)};}
   await admin.from("mvo_metricool_connections").update({brand_id:String(brand.id),last_checked_at:new Date().toISOString(),last_error:null,status:"connected"}).eq("owner_id",ownerId);
   await admin.from("activity_logs").insert({owner_id:ownerId,actor_type:"system",actor_id:"mvo-job-runner",action:"metricool_agent_analytics_read",entity_type:"integration",entity_id:"metricool",details:{brand_id:String(brand.id),from,to,metric_ids:metricIds,read_only:true,published:false}});
   return json(200,{ok:true,brand:{id:brand.id,name:brand.label||brand.name||"Instagram",timezone:brand.timezone||"Europe/Madrid"},from,to,metrics:metricIds,analytics:dataResult.data,competitor_analytics:competitorAnalytics,competitor_posts:competitorPosts,competitor_reels:competitorReels,audience_breakdown:audienceBreakdown,best_times:bestTimes,read_only:true,published:false});
  }catch(e){await admin.from("mvo_metricool_connections").update({last_error:String(e).slice(0,500)}).eq("owner_id",ownerId);return json(502,{ok:false,error:String(e).slice(0,700),published:false});}
 }
 let user:any;try{user=await userFrom(req)}catch(e){return json(401,{error:String(e)==="Error: AUTH_REQUIRED"?"authentication_required":"invalid_session"})}
 const action=String(body.action||"status");
 if(action==="start"){
  try{
   const {data:existing}=await admin.from("mvo_metricool_connections").select("*").eq("owner_id",user.id).maybeSingle();
   let clientId=existing?.client_id||null;let clientSecretId=existing?.client_secret_id||null;
   if(!clientId){
    const registration=await fetch("https://app.metricool.com/oauth/register",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({client_name:"My Virtual Office",redirect_uris:[CALLBACK],grant_types:["authorization_code","refresh_token"],response_types:["code"],token_endpoint_auth_method:"client_secret_post",scope:"mcp:read mcp:write"})});
    const reg=await registration.json().catch(()=>({}));if(!registration.ok||!reg.client_id)throw new Error("Metricool no aceptó el registro dinámico de MVO (HTTP "+registration.status+").");
    clientId=reg.client_id;if(reg.client_secret)clientSecretId=await vaultPut(reg.client_secret,"mvo-metricool-client-"+user.id);
   }
   const state=random(32),verifier=random(48),challenge=b64url(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier)));
   const verifierId=await vaultPut(verifier,"mvo-metricool-pkce-"+user.id);
   const oldPkce=existing?.pkce_secret_id;const expires=new Date(Date.now()+10*60*1000).toISOString();
   const {error:upErr}=await admin.from("mvo_metricool_connections").upsert({owner_id:user.id,client_id:clientId,client_secret_id:clientSecretId,pkce_secret_id:verifierId,oauth_state_hash:await sha(state),oauth_state_expires_at:expires,status:"pending",last_error:null,updated_at:new Date().toISOString()},{onConflict:"owner_id"});
   if(upErr)throw new Error("No se pudo guardar el estado seguro de OAuth.");
   await vaultDelete(oldPkce);
   const auth=new URL("https://app.metricool.com/oauth/authorize");auth.searchParams.set("response_type","code");auth.searchParams.set("client_id",clientId);auth.searchParams.set("redirect_uri",CALLBACK);auth.searchParams.set("scope","mcp:read mcp:write");auth.searchParams.set("state",state);auth.searchParams.set("code_challenge",challenge);auth.searchParams.set("code_challenge_method","S256");
   return json(200,{ok:true,authorization_url:auth.toString(),expires_at:expires});
  }catch(e){return json(502,{ok:false,error:String(e).slice(0,700)})}
 }
 const {data:row}=await admin.from("mvo_metricool_connections").select("*").eq("owner_id",user.id).maybeSingle();
 if(action==="status")return json(200,{ok:true,connected:row?.status==="connected",status:row?.status||"disconnected",last_checked_at:row?.last_checked_at||null,last_error:row?.last_error||null,brand_id:row?.brand_id||null});
 if(action==="probe"){
  if(!row||row.status!=="connected")return json(409,{ok:false,error:"metricool_not_connected"});
  try{
   const access=await refresh(row);
   const init=await mcpRequest(access,"initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"my-virtual-office",version:"1.0.0"}});
   const session=init.sessionId;
   await mcpRequest(access,"notifications/initialized",{},session);
   const listed=await mcpRequest(access,"tools/list",{},session);
   const tools=listed.result?.result?.tools||listed.result?.tools||[];
   await admin.from("mvo_metricool_connections").update({last_checked_at:new Date().toISOString(),last_error:null,status:"connected"}).eq("owner_id",user.id);
   await admin.from("activity_logs").insert({owner_id:user.id,actor_type:"system",actor_id:"mvo-metricool",action:"metricool_mcp_read_probe",entity_type:"integration",entity_id:"metricool",details:{tool_count:tools.length,tool_names:tools.map((x:any)=>x.name).slice(0,40),published:false}});
   return json(200,{ok:true,connected:true,tool_count:tools.length,tools:tools.map((x:any)=>({name:x.name,description:String(x.description||"").slice(0,180)})).slice(0,40),published:false});
  }catch(e){await admin.from("mvo_metricool_connections").update({status:"error",last_error:String(e).slice(0,500)}).eq("owner_id",user.id);return json(502,{ok:false,error:String(e).slice(0,700),published:false})}
 }
 if(action==="analytics"){
  if(!row||row.status!=="connected")return json(409,{ok:false,error:"metricool_not_connected"});
  try{
   const access=await refresh(row);
   const init=await mcpRequest(access,"initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"my-virtual-office",version:"1.1.0"}});
   const session=init.sessionId;
   await mcpRequest(access,"notifications/initialized",{},session);
   const brandResult=await callTool(access,"getBrandSettings",{},session);
   const brandData=brandResult.data?.data||brandResult.data;
   const brand=Array.isArray(brandData)?brandData.find((x:any)=>String(x.id)==="8732224")||brandData[0]:brandData;
   if(!brand?.id)throw new Error("Metricool no devolvió una marca conectada.");
   const now=new Date();
   const to=String(body.to||now.toISOString());
   const from=String(body.from||new Date(now.getTime()-7*86400000).toISOString());
   if(!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(to))||Date.parse(from)>=Date.parse(to)||Date.parse(to)-Date.parse(from)>31*86400000)throw new Error("Rango de fechas no válido (máximo 31 días).");
   const metricIds=["IGEV01","IGEV05","IGEV06","IGEV37","IGEV38","IGEV43","IGEV44","IGEV22","IGEV23","IGEV16","IGEV04"];
   const dataResult=await callTool(access,"getAnalyticsDataByMetrics",{brandId:String(brand.id),metrics:metricIds,from,to},session);
   let competitorAnalytics:any=null;
   try {
    const competitorMetrics=["IGCO01","IGCO02","IGCO03","IGCO04","IGCO06","IGCO07","IGCO08","IGCO09","IGCO10","IGCO12"];
    const competitors=await callTool(access,"getAnalyticsDataByMetrics",{brandId:String(brand.id),metrics:competitorMetrics,from,to},session);
    competitorAnalytics={metrics:competitorMetrics,data:competitors.data};
   } catch(e) {
    competitorAnalytics={unavailable:String(e).slice(0,300),requires_competitors_configured:true};
   }
   let bestTimes:any=null;
   try{const best=await callTool(access,"getBestTimeToPostByNetwork",{brandId:String(brand.id),fromDate:from,toDate:to,socialNetwork:"instagram",timezone:brand.timezone||"Europe/Madrid"},session);bestTimes=best.data;}catch(e){bestTimes={unavailable:String(e).slice(0,240)};}
   await admin.from("mvo_metricool_connections").update({brand_id:String(brand.id),last_checked_at:new Date().toISOString(),last_error:null,status:"connected"}).eq("owner_id",user.id);
   await admin.from("activity_logs").insert({owner_id:user.id,actor_type:"system",actor_id:"mvo-metricool",action:"metricool_analytics_read",entity_type:"integration",entity_id:"metricool",details:{brand_id:String(brand.id),from,to,metric_ids:metricIds,read_only:true,published:false}});
   return json(200,{ok:true,brand:{id:brand.id,name:brand.label||brand.name||"Instagram",timezone:brand.timezone||"Europe/Madrid"},from,to,metrics:metricIds,analytics:dataResult.data,competitor_analytics:competitorAnalytics,competitor_posts:competitorPosts,competitor_reels:competitorReels,audience_breakdown:audienceBreakdown,best_times:bestTimes,read_only:true,published:false});
  }catch(e){await admin.from("mvo_metricool_connections").update({last_error:String(e).slice(0,500)}).eq("owner_id",user.id);return json(502,{ok:false,error:String(e).slice(0,700),published:false});}
 }
 return json(400,{error:"unknown_action"});
});