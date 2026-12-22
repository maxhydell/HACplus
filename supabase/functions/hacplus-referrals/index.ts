import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const reply=(body:Record<string,unknown>,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const sha256=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,"0")).join("");
const clean=(v:unknown,max=256)=>typeof v==="string"&&v.length>0&&v.length<=max?v:null;
const newCode=()=>"HAC"+Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[b%36]).join("");
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({ok:false,error:"Use POST."},405);
 try{
  const body=await req.json(),token=clean(body.access_token),action=clean(body.action,32);
  if(!token||token.length<40||!["summary","attribute"].includes(action||""))return reply({ok:false,error:"Invalid referral request."},400);
  const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const {data:resolved,error:resolveError}=await admin.rpc("hac_resolve_student_access",{p_token_hash:await sha256(token)});
  const student=Array.isArray(resolved)?resolved[0]:null;
  if(resolveError||!student?.student_id)return reply({ok:false,error:"Your HAC+ session expired. Sign in again."},401);
  const studentId=String(student.student_id);
  if(action==="attribute"){
   const {data:accessRow,error:accessRowError}=await admin.from("hac_student_access").select("created_at").eq("student_id",studentId).maybeSingle();
   if(accessRowError)throw accessRowError;
   const accountCreatedAt=accessRow?.created_at?new Date(accessRow.created_at).getTime():0;
   const isNewAccount=accountCreatedAt>0&&Date.now()-accountCreatedAt<=7*86400000;
   const code=clean(body.referral_code,24)?.trim().toUpperCase();
   if(code&&isNewAccount){
    const {data:owner,error}=await admin.from("hacplus_referral_codes").select("student_id").eq("code",code).maybeSingle();if(error)throw error;
    if(owner?.student_id&&owner.student_id!==studentId){
     const {data:existing,error:existingError}=await admin.from("hacplus_referrals").select("id").eq("referred_student_id",studentId).maybeSingle();if(existingError)throw existingError;
     if(!existing){
      const {data:inserted,error:insertError}=await admin.from("hacplus_referrals").insert({referrer_student_id:owner.student_id,referred_student_id:studentId,referral_code:code,status:"qualified",qualified_at:new Date().toISOString()}).select("id").single();
      if(insertError&&insertError.code!=="23505")throw insertError;
      if(inserted){
       await grantDays(admin,studentId,"referral_friend","friend-"+inserted.id,30);
       const {count,error:countError}=await admin.from("hacplus_referrals").select("id",{count:"exact",head:true}).eq("referrer_student_id",owner.student_id).eq("status","qualified");if(countError)throw countError;
       const n=count??0;if(n>0&&n%3===0)await grantDays(admin,String(owner.student_id),"referral_milestone","three-"+n,90);
      }
     }
    }
   }
  }
  let {data:codeRow,error:codeError}=await admin.from("hacplus_referral_codes").select("code").eq("student_id",studentId).maybeSingle();if(codeError)throw codeError;
  if(!codeRow){for(let i=0;i<5&&!codeRow;i++){const {data,error}=await admin.from("hacplus_referral_codes").insert({student_id:studentId,code:newCode()}).select("code").single();if(!error)codeRow=data;else if(error.code!=="23505")throw error;if(!codeRow){const retry=await admin.from("hacplus_referral_codes").select("code").eq("student_id",studentId).maybeSingle();if(retry.error)throw retry.error;codeRow=retry.data;}}}
  if(!codeRow?.code)throw new Error("Could not allocate a referral code.");
  const [{count:qualified,error:refError},{data:grants,error:grantError}]=await Promise.all([
   admin.from("hacplus_referrals").select("id",{count:"exact",head:true}).eq("referrer_student_id",studentId).eq("status","qualified"),
   admin.from("hacplus_premium_grants").select("source,expires_at").eq("student_id",studentId).gt("expires_at",new Date().toISOString())
  ]);if(refError)throw refError;if(grantError)throw grantError;
  const total=qualified??0,earned=(grants??[]).reduce((n,g)=>n+(g.source==="referral_friend"?30:g.source==="referral_milestone"?90:0),0);
  return reply({ok:true,code:codeRow.code,qualified_referrals:total,milestone_progress:total%3,milestone_remaining:3-total%3,reward_days_earned:earned,active_grants:(grants??[]).map(g=>({source:g.source,expires_at:g.expires_at}))});
 }catch(e){console.error("HAC+ referrals:",e instanceof Error?e.message:"unknown");return reply({ok:false,error:"Could not load referral information. Try again."},500);}
});
async function grantDays(admin:ReturnType<typeof createClient>,studentId:string,source:string,sourceKey:string,days:number){
 const {data:active,error}=await admin.from("hacplus_premium_grants").select("expires_at").eq("student_id",studentId).gt("expires_at",new Date().toISOString()).order("expires_at",{ascending:false}).limit(1).maybeSingle();if(error)throw error;
 const start=active?.expires_at&&new Date(active.expires_at)>new Date()?new Date(active.expires_at):new Date();
 const end=new Date(start.getTime()+days*86400000);
 const {error:insertError}=await admin.from("hacplus_premium_grants").insert({student_id:studentId,source,source_key:sourceKey,starts_at:start.toISOString(),expires_at:end.toISOString()});if(insertError&&insertError.code!=="23505")throw insertError;
}