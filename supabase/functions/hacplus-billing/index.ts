import { createClient } from "npm:@supabase/supabase-js@2";

const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": req.headers.get("Origin") ?? "*",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, status = 200, headers: Record<string,string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type":"application/json", "Cache-Control":"no-store", ...headers } });
const enc = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value))));
}
function requiredEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required function secret: ${name}`);
  return value;
}
async function stripePost(path: string, params: URLSearchParams) {
  const key = requiredEnv("STRIPE_SECRET_KEY");
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method:"POST",
    headers:{ Authorization:`Bearer ${key}`, "Content-Type":"application/x-www-form-urlencoded" },
    body:params,
  });
  const data = await response.json();
  if (!response.ok) {
    console.error("Stripe API request failed", path, response.status, data?.error?.type ?? "unknown");
    throw new Error(data?.error?.message ?? "Stripe request failed.");
  }
  return data;
}
const appUrl = () => requiredEnv("HACPLUS_APP_URL").replace(/\/$/,"");

Deno.serve(async (req: Request) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (req.method !== "POST") return json({ok:false,error:"Use POST."},405,headers);
  try {
    const body = await req.json();
    const token = typeof body.access_token === "string" ? body.access_token : "";
    if (token.length < 40 || token.length > 256) return json({ok:false,error:"Your HAC+ session is missing. Sign in again."},401,headers);
    const action = body.action;
    if (!["checkout","portal","status"].includes(action)) return json({ok:false,error:"Unknown billing action."},400,headers);

    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const admin = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false}});
    const tokenHash = await sha256(token);
    const {data: resolved,error: resolveError} = await admin.rpc("hac_resolve_student_access",{p_token_hash:tokenHash});
    const student = Array.isArray(resolved) ? resolved[0] : null;
    if (resolveError || !student?.student_id) return json({ok:false,error:"Your HAC+ session expired. Sign in again."},401,headers);
    const studentId = student.student_id as string;

    if (action === "status") {
      const {data: rows,error} = await admin.from("hacplus_subscriptions")
        .select("status,billing_interval,current_period_end,trial_end,cancel_at_period_end")
        .eq("student_id",studentId).order("updated_at",{ascending:false}).limit(5);
      if (error) throw error;
      const current = (rows ?? []).find((r: {status:string}) => ["active","trialing","past_due"].includes(r.status)) ?? (rows ?? [])[0] ?? null;
      const premium = !!current && ["active","trialing"].includes(current.status);
      const {data: trialCustomer} = await admin.from("hacplus_stripe_customers")
        .select("trial_used_at").eq("student_id",studentId).maybeSingle();
      const trialEligible = !trialCustomer?.trial_used_at && (rows ?? []).length === 0;
      return json({ok:true,premium,subscription:current,trial_eligible:trialEligible},200,headers);
    }

    const {data: customerRow,error: customerError} = await admin.from("hacplus_stripe_customers")
      .select("stripe_customer_id,trial_used_at").eq("student_id",studentId).maybeSingle();
    if (customerError) throw customerError;
    if (action === "portal") {
      if (!customerRow?.stripe_customer_id) return json({ok:false,error:"No Premium billing account exists yet."},404,headers);
      const portal = await stripePost("billing_portal/sessions",new URLSearchParams({
        customer:customerRow.stripe_customer_id,
        return_url:`${appUrl()}/?billing=return`,
      }));
      return json({ok:true,url:portal.url},200,headers);
    }

    const interval = body.interval === "year" ? "year" : body.interval === "month" ? "month" : null;
    if (!interval) return json({ok:false,error:"Choose monthly or annual billing."},400,headers);
    const priceId = requiredEnv(interval === "month" ? "STRIPE_PRICE_MONTHLY" : "STRIPE_PRICE_ANNUAL");
    const promoCodes: Record<string, string[]> = {
      month: ["HAC20", "HAC50", "FREEHAC"],
      year: ["HACPLUS20", "HACPLUS50", "HACPLUSFREE"],
    };
    const promoCode = typeof body.promo_code === "string" ? body.promo_code.trim().toUpperCase() : "";
    if (promoCode && !promoCodes[interval].includes(promoCode)) {
      return json({ok:false,error:"That promo code isn't valid for the selected plan."},400,headers);
    }
    const {data: existingRows,error: existingError} = await admin.from("hacplus_subscriptions")
      .select("status").eq("student_id",studentId).in("status",["active","trialing"]).limit(1);
    if (existingError) throw existingError;
    if ((existingRows ?? []).length > 0) return json({ok:false,error:"You already have an active Premium subscription. Use Manage subscription to change or cancel it."},409,headers);
    let customerId = customerRow?.stripe_customer_id as string | undefined;
    if (!customerId) {
      const customer = await stripePost("customers",new URLSearchParams({
        "metadata[hacplus_student_id]":studentId,
        "metadata[product]":"HAC+",
      }));
      customerId = customer.id;
      const {error: saveCustomerError} = await admin.from("hacplus_stripe_customers").upsert({
        student_id:studentId,stripe_customer_id:customerId,updated_at:new Date().toISOString(),
      },{onConflict:"student_id"});
      if (saveCustomerError) throw saveCustomerError;
    }
    const {count: priorCount,error: priorError} = await admin.from("hacplus_subscriptions")
      .select("id",{count:"exact",head:true}).eq("student_id",studentId);
    if (priorError) throw priorError;
    const trialEligible = !customerRow?.trial_used_at && (priorCount ?? 0) === 0;
    if (action === "trial" && !trialEligible) return json({ok:false,error:"The free trial is not available for this account."},409,headers);
    const params = new URLSearchParams({
      mode:"subscription",
      customer:customerId,
      "line_items[0][price]":priceId,
      "line_items[0][quantity]":"1",
      success_url:`${appUrl()}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:`${appUrl()}/?checkout=cancelled`,
      client_reference_id:studentId,
      "metadata[hacplus_student_id]":studentId,
      "subscription_data[metadata][hacplus_student_id]":studentId,
      "subscription_data[metadata][hacplus_product]":"HAC+ Premium",
      "subscription_data[trial_settings][end_behavior][missing_payment_method]":"cancel",
      payment_method_collection:"always",
    });
    if (promoCode) {
      params.set("discounts[0][coupon]", promoCode);
      params.set("metadata[hacplus_promo_code]", promoCode);
    }
    if (action === "trial") params.set("subscription_data[trial_period_days]","14");
    const session = await stripePost("checkout/sessions",params);
    return json({ok:true,url:session.url,trial_offered:action === "trial"},200,headers);
  } catch (error) {
    console.error("HAC+ billing error:",error instanceof Error ? error.message : "unknown");
    return json({ok:false,error:error instanceof Error ? error.message : "Billing request failed."},500,headers);
  }
});