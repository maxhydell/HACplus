import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set(["https://hacplus.app", "https://www.hacplus.app", "https://maxhydell.github.io"]);
const headers = (req: Request) => ({
  "Access-Control-Allow-Origin": allowedOrigins.has(req.headers.get("Origin") ?? "") ? req.headers.get("Origin") : "null",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error("Server configuration unavailable.");
  return value;
};
async function stripePost(path: string, params: URLSearchParams) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
  });
  const result = await response.json();
  if (!response.ok) {
    console.error("Admin Stripe operation failed", response.status, result?.error?.type ?? "unknown");
    throw new Error("Stripe could not complete the requested action.");
  }
  return result;
}
async function stripeDelete(path: string) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}` },
  });
  const result = await response.json();
  if (!response.ok) {
    console.error("Admin Stripe cancellation failed", response.status, result?.error?.type ?? "unknown");
    throw new Error("Stripe could not complete the requested action.");
  }
  return result;
}
function date(value: unknown) {
  if (typeof value !== "number" || value <= 0) return null;
  return new Date(value * 1000).toISOString();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(req) });
  if (req.headers.get("Origin") && !allowedOrigins.has(req.headers.get("Origin") ?? "")) return json(req, { ok: false, error: "Origin not allowed." }, 403);
  if (req.method !== "POST") return json(req, { ok: false, error: "Use POST." }, 405);
  try {
    const authorization = req.headers.get("Authorization") ?? "";
    const token = authorization.replace(/^Bearer\s+/i, "");
    if (!token) return json(req, { ok: false, error: "Sign in again to continue." }, 401);
    const url = env("SUPABASE_URL");
    const service = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const authClient = createClient(url, env("SUPABASE_ANON_KEY"), { auth: { persistSession: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    const email = (authData.user?.email ?? "").toLowerCase();
    if (authError || !email) return json(req, { ok: false, error: "Sign in again to continue." }, 401);
    const { data: admin, error: adminError } = await service.from("hacplus_admins").select("role,enabled").eq("email", email).maybeSingle();
    if (adminError || !admin?.enabled) return json(req, { ok: false, error: "Administrator access is required." }, 403);
    const body = await req.json();
    const action = body?.action;
    if (action === "offers_list") {
      if (!["owner","admin"].includes(admin.role)) return json(req,{ok:false,error:"Owner or admin access is required."},403);
      const {data,error}=await service.from("hacplus_campaign_links")
        .select("id,slug,display_name,headline,offer_type,discount_percent,trial_days,max_redemptions,reserved_count,redemption_count,starts_at,expires_at,enabled,created_at")
        .order("created_at",{ascending:false}).limit(250);
      if(error)throw error;
      return json(req,{ok:true,offers:data??[]});
    }
    if (action === "offer_create") {
      if (!["owner","admin"].includes(admin.role)) return json(req,{ok:false,error:"Owner or admin access is required."},403);
      const displayName=typeof body.display_name==="string"?body.display_name.trim().slice(0,80):"";
      const headline=typeof body.headline==="string"?body.headline.trim().slice(0,100):"";
      const description=typeof body.description==="string"?body.description.trim().slice(0,500):"";
      const type=body.offer_type==="trial"?"trial":body.offer_type==="discount"?"discount":null;
      const max=body.max_redemptions===null?null:Number(body.max_redemptions??1);
      if(!displayName||!headline||!type||!(max===null||(Number.isInteger(max)&&max>=1&&max<=10000)))
        return json(req,{ok:false,error:"Enter a name, headline, valid offer type, and redemption limit."},400);
      const discount=Number(body.discount_percent),trial=Number(body.trial_days);
      if(type==="discount"&&(!Number.isInteger(discount)||discount<1||discount>100))
        return json(req,{ok:false,error:"Discount must be between 1% and 100%."},400);
      if(type==="trial"&&(!Number.isInteger(trial)||trial<1||trial>90))
        return json(req,{ok:false,error:"Trial must be between 1 and 90 days."},400);
      let expiresAt:null|string=null;
      if(body.expires_at){
        const raw=String(body.expires_at).trim();
        const parsed=new Date(raw+"T23:59:59.000Z");
        if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(raw)||Number.isNaN(parsed.valueOf())||parsed<=new Date())
          return json(req,{ok:false,error:"Choose a valid future expiration date."},400);
        expiresAt=parsed.toISOString();
      }
      const baseSlug=(displayName.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,32)||"premium-offer");
      const randomSlug=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>"abcdefghijklmnopqrstuvwxyz0123456789"[b%36]).join("");
      let slug="";
      let couponId:string|null=null;
      let created:any=null;
      let insertError:any=null;
      for(let attempt=0;attempt<4;attempt++){
        slug=baseSlug+"-"+randomSlug();
        if(type==="discount"){
          const coupon=await stripePost("coupons",new URLSearchParams({
            duration:"once",
            percent_off:String(discount),
            name:(displayName+" · HAC+ offer").slice(0,40),
            "metadata[hacplus_campaign_slug]":slug
          }));
          couponId=coupon.id;
        }
        const row={slug,display_name:displayName,headline,description,offer_type:type,discount_percent:type==="discount"?discount:null,trial_days:type==="trial"?trial:null,stripe_coupon_id:couponId,max_redemptions:max,expires_at:expiresAt,created_by:email,enabled:true};
        const inserted=await service.from("hacplus_campaign_links").insert(row).select("id,slug,display_name,headline,offer_type,discount_percent,trial_days,max_redemptions,expires_at,enabled").single();
        created=inserted.data;
        insertError=inserted.error;
        if(!insertError)break;
        if(insertError.code!=="23505")throw insertError;
        if(couponId){
          await fetch("https://api.stripe.com/v1/coupons/"+encodeURIComponent(couponId),{
            method:"DELETE",
            headers:{Authorization:"Bearer "+env("STRIPE_SECRET_KEY")}
          });
          couponId=null;
        }
      }
      if(insertError||!created)throw insertError??new Error("Could not allocate a unique offer link. Please retry.");
      await service.from("hacplus_events").insert({event_type:"admin_action",actor_email:email,metadata:{action:"campaign_offer_created",offer_id:created.id,offer_type:type},created_at:new Date().toISOString()});
      return json(req,{ok:true,offer:created});
    }
    if (action === "offer_toggle") {
      if (!["owner","admin"].includes(admin.role)) return json(req,{ok:false,error:"Owner or admin access is required."},403);
      if(typeof body.id!=="string"||typeof body.enabled!=="boolean")return json(req,{ok:false,error:"Choose an offer and enabled state."},400);
      const {data:updated,error}=await service.from("hacplus_campaign_links").update({enabled:body.enabled,updated_at:new Date().toISOString()}).eq("id",body.id).select("id,enabled").maybeSingle();
      if(error)throw error;
      if(!updated)return json(req,{ok:false,error:"Offer not found."},404);
      await service.from("hacplus_events").insert({event_type:"admin_action",actor_email:email,metadata:{action:"campaign_offer_toggled",offer_id:updated.id,enabled:updated.enabled},created_at:new Date().toISOString()});
      return json(req,{ok:true,offer:updated});
    }
    if (action === "list") {
      const { data: rows, error } = await service.from("hacplus_subscriptions")
        .select("id,student_id,billing_interval,status,current_period_end,trial_end,ended_at,cancel_at_period_end,created_at,updated_at")
        .order("updated_at", { ascending: false }).limit(1000);
      if (error) throw error;
      const ids = [...new Set((rows ?? []).map((row: {student_id:string}) => row.student_id).filter(Boolean))];
      let customerIds = new Set<string>();
      if (ids.length) {
        const { data: customers, error: customerError } = await service.from("hacplus_stripe_customers")
          .select("student_id,stripe_customer_id").in("student_id", ids);
        if (customerError) throw customerError;
        customerIds = new Set((customers ?? []).filter((row: {stripe_customer_id:string|null}) => !!row.stripe_customer_id).map((row: {student_id:string}) => row.student_id));
      }
      return json(req, { ok: true, subscriptions: (rows ?? []).map((row: Record<string, unknown>) => ({
        id: row.id,
        student_ref: String(row.student_id ?? "").slice(0, 8),
        billing_interval: row.billing_interval,
        status: row.status,
        current_period_end: row.current_period_end,
        trial_end: row.trial_end,
        ended_at: row.ended_at,
        cancel_at_period_end: row.cancel_at_period_end === true,
        has_billing_account: customerIds.has(String(row.student_id ?? "")),
      })) });
    }
    if (!["cancel", "cancel_now", "resume_cancel", "extend_trial", "portal"].includes(action) || typeof body.id !== "string") {
      return json(req, { ok: false, error: "Unknown subscription action." }, 400);
    }
    if (action !== "portal" && !["owner", "admin"].includes(admin.role)) {
      return json(req, { ok: false, error: "Owner or admin access is required to change subscriptions." }, 403);
    }
    const { data: row, error: rowError } = await service.from("hacplus_subscriptions")
      .select("id,student_id,stripe_subscription_id,status,cancel_at_period_end")
      .eq("id", body.id).maybeSingle();
    if (rowError) throw rowError;
    if (!row) return json(req, { ok: false, error: "Subscription record not found." }, 404);
    if (action === "portal") {
      const { data: customer, error } = await service.from("hacplus_stripe_customers")
        .select("stripe_customer_id").eq("student_id", row.student_id).maybeSingle();
      if (error) throw error;
      if (!customer?.stripe_customer_id) return json(req, { ok: false, error: "No billing account is linked to this subscription." }, 404);
      const portal = await stripePost("billing_portal/sessions", new URLSearchParams({
        customer: customer.stripe_customer_id,
        return_url: "https://hacplus.app/admin/",
      }));
      return json(req, { ok: true, url: portal.url });
    }
    if (!row.stripe_subscription_id) return json(req, { ok: false, error: "This record has no Stripe subscription." }, 409);
    if (action === "extend_trial") {
      const days = Number(body.days);
      if (![7, 14, 30].includes(days)) return json(req, { ok: false, error: "Choose a 7, 14, or 30 day trial extension." }, 400);
      if (row.status !== "trialing") return json(req, { ok: false, error: "Only an active free trial can be extended." }, 409);
      const { data: current, error: currentError } = await service.from("hacplus_subscriptions")
        .select("trial_end").eq("id", row.id).maybeSingle();
      if (currentError) throw currentError;
      const currentEnd = current?.trial_end ? Math.floor(new Date(current.trial_end).getTime() / 1000) : 0;
      if (!currentEnd || !Number.isFinite(currentEnd)) return json(req, { ok: false, error: "The current trial end date is unavailable." }, 409);
      const newEnd = currentEnd + days * 86400;
      const updated = await stripePost(`subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`,
        new URLSearchParams({ trial_end: String(newEnd), proration_behavior: "none" }));
      const { error: saveError } = await service.from("hacplus_subscriptions").update({
        trial_end: date(updated.trial_end), current_period_end: date(updated.current_period_end), updated_at: new Date().toISOString(),
      }).eq("id", row.id);
      if (saveError) throw saveError;
      const { error: auditError } = await service.from("hacplus_events").insert({
        event_type: "admin_action", actor_email: email, student_id: row.student_id,
        metadata: { action: "subscription_trial_extended", days, subscription_ref: String(row.id).slice(0, 8) },
        created_at: new Date().toISOString(),
      });
      if (auditError) console.error("Admin subscription audit write failed");
      return json(req, { ok: true, trial_end: date(updated.trial_end) });
    }
    if (action === "cancel" && !["active", "trialing"].includes(row.status)) return json(req, { ok: false, error: "Only active or trial subscriptions can be canceled." }, 409);
    if (action === "cancel_now" && !["active", "trialing"].includes(row.status)) return json(req, { ok: false, error: "Only active or trial subscriptions can be canceled." }, 409);
    if (action === "resume_cancel" && row.cancel_at_period_end !== true) return json(req, { ok: false, error: "This subscription has no scheduled cancellation." }, 409);
    const cancelAtPeriodEnd = action === "cancel";
    const updated = action === "cancel_now"
      ? await stripeDelete(`subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`)
      : await stripePost(`subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`,
        new URLSearchParams({ cancel_at_period_end: String(cancelAtPeriodEnd) }));
    const patch = {
      status: updated.status ?? row.status,
      cancel_at_period_end: updated.cancel_at_period_end === true,
      current_period_end: date(updated.current_period_end),
      trial_end: date(updated.trial_end),
      canceled_at: date(updated.canceled_at),
      ended_at: date(updated.ended_at),
      updated_at: new Date().toISOString(),
    };
    const { error: saveError } = await service.from("hacplus_subscriptions").update(patch).eq("id", row.id);
    if (saveError) throw saveError;
    const auditAction = action === "cancel_now" ? "subscription_canceled_immediately" : cancelAtPeriodEnd ? "subscription_cancel_at_period_end" : "subscription_resume";
    const { error: auditError } = await service.from("hacplus_events").insert({
      event_type: "admin_action",
      actor_email: email,
      student_id: row.student_id,
      metadata: { action: auditAction, subscription_ref: String(row.id).slice(0, 8) },
      created_at: new Date().toISOString(),
    });
    if (auditError) console.error("Admin subscription audit write failed");
    return json(req, { ok: true, cancel_at_period_end: patch.cancel_at_period_end, status: patch.status });
  } catch (error) {
    console.error("Admin billing request failed", error instanceof Error ? error.message : "unknown");
    return json(req, { ok: false, error: error instanceof Error ? error.message : "Subscription request failed." }, 500);
  }
});
