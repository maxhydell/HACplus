import { createClient } from "npm:@supabase/supabase-js@2";
const allowedOrigins=new Set(["https://hacplus.app","https://www.hacplus.app","https://maxhydell.github.io"]);
const headers=(req:Request)=>({"Access-Control-Allow-Origin":allowedOrigins.has(req.headers.get("Origin")??"")?req.headers.get("Origin"):"null","Access-Control-Allow-Headers":"authorization,content-type,apikey,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin","Content-Type":"application/json","Cache-Control":"no-store"});
const reply=(req:Request,body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:headers(req)});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.headers.get("Origin")&&!allowedOrigins.has(req.headers.get("Origin")??""))return reply(req,{ok:false,error:"Origin not allowed."},403);
 if(req.method!=="POST")return reply(req,{ok:false,error:"Use POST."},405);
 try{
  const body=await req.json(),slug=typeof body.slug==="string"?body.slug.trim().toLowerCase():"";
  if(!/^[a-z0-9][a-z0-9-]{2,47}$/.test(slug))return reply(req,{ok:false,error:"This personalized link is not valid."},400);
  const admin=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const {data,error}=await admin.from("hacplus_campaign_links").select("id,slug,display_name,headline,description,offer_type,discount_percent,trial_days,starts_at,expires_at,enabled,max_redemptions,reserved_count,redemption_count").eq("slug",slug).maybeSingle();
  if(error)throw error;
  if(!data)return reply(req,{ok:false,error:"This personalized offer could not be found."},404);
  const now=Date.now(),starts=new Date(data.starts_at).getTime(),expires=data.expires_at?new Date(data.expires_at).getTime():null;
  const staleBefore=new Date(now-30*60*1000).toISOString();
  await admin.from("hacplus_campaign_redemptions").update({status:"expired"}).eq("offer_id",data.id).eq("status","pending").lt("created_at",staleBefore);
  const [{count:reserved,error:reservedError},{count:redeemed,error:redeemedError}]=await Promise.all([
   admin.from("hacplus_campaign_redemptions").select("id",{count:"exact",head:true}).eq("offer_id",data.id).eq("status","pending").gte("created_at",staleBefore),
   admin.from("hacplus_campaign_redemptions").select("id",{count:"exact",head:true}).eq("offer_id",data.id).eq("status","redeemed")
  ]);
  if(reservedError)throw reservedError;if(redeemedError)throw redeemedError;
  await admin.from("hacplus_campaign_links").update({reserved_count:reserved??0,redemption_count:redeemed??0}).eq("id",data.id);
  const available=data.enabled&&starts<=now&&(!expires||expires>now)&&(data.max_redemptions===null||(reserved??0)+(redeemed??0)<Number(data.max_redemptions));
  if(!available)return reply(req,{ok:false,error:"This personalized offer has expired or is no longer available."},410);
  return reply(req,{ok:true,offer:{slug:data.slug,display_name:data.display_name,headline:data.headline,description:data.description,offer_type:data.offer_type,discount_percent:data.discount_percent,trial_days:data.trial_days,expires_at:data.expires_at}});
 }catch(error){console.error("HAC+ public offer lookup failed",error instanceof Error?error.message:"unknown");return reply(req,{ok:false,error:"Could not load this offer right now."},500);}
});
