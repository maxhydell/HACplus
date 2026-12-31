import { createClient } from "npm:@supabase/supabase-js@2";
const enc = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
function env(name:string) { const value=Deno.env.get(name); if(!value) throw new Error(`Missing required function secret: ${name}`); return value; }
async function verifyStripeSignature(raw:string, header:string, secret:string) {
  const parts=header.split(",").map(x=>x.trim());
  const timestamp=parts.find(x=>x.startsWith("t="))?.slice(2);
  const signatures=parts.filter(x=>x.startsWith("v1=")).map(x=>x.slice(3));
  if(!timestamp || !/^\d+$/.test(timestamp) || !signatures.length) return false;
  if(Math.abs(Date.now()/1000-Number(timestamp))>300) return false;
  const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const payload=enc.encode(`${timestamp}.${raw}`);
  for(const sig of signatures){
    if(!/^[0-9a-f]{64}$/i.test(sig)) continue;
    const bytes=new Uint8Array(sig.match(/.{2}/g)!.map(part=>parseInt(part,16)));
    if(await crypto.subtle.verify("HMAC",key,bytes,payload)) return true;
  }
  return false;
}
function iso(epoch:unknown) { return typeof epoch==="number" && epoch>0 ? new Date(epoch*1000).toISOString() : null; }

Deno.serve(async(req:Request)=>{
  if(req.method!=="POST") return new Response("Method not allowed",{status:405});
  const raw=await req.text();
  const signature=req.headers.get("stripe-signature") ?? "";
  let webhookSecret:string;
  try { webhookSecret=env("STRIPE_WEBHOOK_SECRET"); } catch { console.error("STRIPE_WEBHOOK_SECRET is not configured"); return new Response("Webhook is not configured",{status:500}); }
  if(!await verifyStripeSignature(raw,signature,webhookSecret)) return new Response("Invalid signature",{status:400});
  let event:Record<string,any>;
  try { event=JSON.parse(raw); } catch { return new Response("Invalid JSON",{status:400}); }
  if(event.livemode!==true) return new Response("Ignoring non-live event",{status:400});
  const admin=createClient(env("SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false}});
  const {error: ledgerError}=await admin.from("hacplus_stripe_events").insert({stripe_event_id:event.id,event_type:event.type});
  if(ledgerError) {
    if(ledgerError.code==="23505") return Response.json({received:true,duplicate:true});
    console.error("Stripe event ledger write failed",ledgerError.message);
    return new Response("Could not record event",{status:500});
  }
  try {
    if(typeof event.type==="string" && event.type.startsWith("customer.subscription.")) {
      const sub=event.data?.object ?? {};
      const customerId=typeof sub.customer==="string" ? sub.customer : sub.customer?.id;
      const {data:customer,error:customerError}=await admin.from("hacplus_stripe_customers")
        .select("student_id,trial_used_at").eq("stripe_customer_id",customerId).maybeSingle();
      if(customerError) throw customerError;
      const studentId=customer?.student_id ?? sub.metadata?.hacplus_student_id;
      if(!studentId) throw new Error("No HAC+ student mapping for Stripe customer.");
      const item=sub.items?.data?.[0] ?? {};
      const price=item.price ?? {};
      const interval=price.recurring?.interval==="year" ? "year" : "month";
      const status=String(sub.status ?? "incomplete");
      const allowed=["incomplete","incomplete_expired","trialing","active","past_due","canceled","unpaid","paused"];
      if(!allowed.includes(status)) throw new Error("Unrecognized Stripe subscription status.");
      const row={
        student_id:studentId,
        stripe_subscription_id:sub.id,
        stripe_customer_id:customerId,
        stripe_price_id:price.id ?? "",
        billing_interval:interval,
        status,
        current_period_start:iso(item.current_period_start ?? sub.current_period_start),
        current_period_end:iso(item.current_period_end ?? sub.current_period_end),
        trial_start:iso(sub.trial_start),
        trial_end:iso(sub.trial_end),
        cancel_at_period_end:sub.cancel_at_period_end===true,
        canceled_at:iso(sub.canceled_at),
        ended_at:iso(sub.ended_at),
        latest_invoice_id:typeof sub.latest_invoice==="string" ? sub.latest_invoice : sub.latest_invoice?.id ?? null,
        updated_at:new Date().toISOString(),
      };
      const {error:upsertError}=await admin.from("hacplus_subscriptions").upsert(row,{onConflict:"stripe_subscription_id"});
      if(upsertError) throw upsertError;
      const campaignOfferId=typeof sub.metadata?.hacplus_campaign_offer_id==="string"?sub.metadata.hacplus_campaign_offer_id:null;
      if(campaignOfferId) {
        const {error:offerError}=await admin.rpc("hac_complete_campaign_offer",{
          p_offer_id:campaignOfferId,p_student_id:String(studentId),p_subscription_id:String(sub.id)
        });
        if(offerError)throw offerError;
      }
      if(sub.trial_start || sub.trial_end) {
        const {error}=await admin.from("hacplus_stripe_customers").update({trial_used_at:customer?.trial_used_at ?? new Date().toISOString(),updated_at:new Date().toISOString()}).eq("student_id",studentId);
        if(error) throw error;
      }
    } else if(event.type==="invoice.payment_failed") {
      const invoice=event.data?.object ?? {};
      const subId=typeof invoice.subscription==="string" ? invoice.subscription : invoice.subscription?.id ?? invoice.parent?.subscription_details?.subscription ?? invoice.lines?.data?.[0]?.parent?.subscription_item_details?.subscription;
      if(subId) {
        const {error}=await admin.from("hacplus_subscriptions").update({status:"past_due",updated_at:new Date().toISOString()}).eq("stripe_subscription_id",subId);
        if(error) throw error;
      }
    }
    return Response.json({received:true});
  } catch(error) {
    // Permit Stripe to retry a failed processing attempt by removing the idempotency row.
    await admin.from("hacplus_stripe_events").delete().eq("stripe_event_id",event.id);
    console.error("Stripe webhook processing failed",error instanceof Error?error.message:"unknown");
    return new Response("Webhook processing failed",{status:500});
  }
});