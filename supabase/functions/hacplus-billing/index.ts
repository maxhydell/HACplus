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
async function stripeGet(path: string) {
  const key = requiredEnv("STRIPE_SECRET_KEY");
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method:"GET",
    headers:{ Authorization:`Bearer ${key}` },
  });
  const data = await response.json();
  if (!response.ok) {
    console.error("Stripe API request failed", path, response.status, data?.error?.type ?? "unknown");
    throw new Error(data?.error?.message ?? "Stripe request failed.");
  }
  return data;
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
    if (!["checkout","trial","portal","status","billing_data","invoice_pdf","cancel","resume","change_plan","setup_intent","set_default_payment_method"].includes(action)) return json({ok:false,error:"Unknown billing action."},400,headers);

    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const admin = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false}});
    const tokenHash = await sha256(token);
    const {data: resolved,error: resolveError} = await admin.rpc("hac_resolve_student_access",{p_token_hash:tokenHash});
    const student = Array.isArray(resolved) ? resolved[0] : null;
    if (resolveError || !student?.student_id) return json({ok:false,error:"Your HAC+ session expired. Sign in again."},401,headers);
    const studentId = student.student_id as string;

    if (action === "status") {
      const {data: customer} = await admin.from("hacplus_stripe_customers").select("stripe_customer_id,trial_used_at").eq("student_id",studentId).maybeSingle();
      let current:any=null;
      if(customer?.stripe_customer_id){
        const live=await stripeGet("subscriptions?customer="+encodeURIComponent(customer.stripe_customer_id)+"&status=all&limit=20");
        const rows=(live.data??[]).filter((x:any)=>["active","trialing","past_due","unpaid","canceled"].includes(x.status)).sort((x:any,y:any)=>(y.created??0)-(x.created??0));
        const sub=rows.find((x:any)=>["active","trialing","past_due"].includes(x.status))??rows[0]??null;
        if(sub){
          const item=sub.items?.data?.[0]??{},price=item.price??{};
          current={stripe_subscription_id:sub.id,status:sub.status,billing_interval:price.recurring?.interval==="year"?"year":"month",current_period_end:item.current_period_end?new Date(item.current_period_end*1000).toISOString():null,trial_end:sub.trial_end?new Date(sub.trial_end*1000).toISOString():null,cancel_at_period_end:sub.cancel_at_period_end===true};
          const {error:syncError}=await admin.from("hacplus_subscriptions").upsert({student_id:studentId,stripe_customer_id:customer.stripe_customer_id,stripe_subscription_id:sub.id,stripe_price_id:price.id??"",billing_interval:current.billing_interval,status:sub.status,current_period_end:current.current_period_end,trial_end:current.trial_end,cancel_at_period_end:current.cancel_at_period_end,updated_at:new Date().toISOString()},{onConflict:"stripe_subscription_id"});
          if(syncError)throw syncError;
        }
      }
      const {data:grantRows,error:grantError}=await admin.from("hacplus_premium_grants").select("expires_at").eq("student_id",studentId).lte("starts_at",new Date().toISOString()).gt("expires_at",new Date().toISOString()).order("expires_at",{ascending:false}).limit(1);
      if(grantError)throw grantError;
      const grantActive=Array.isArray(grantRows)&&grantRows.length>0;
      const premium=(!!current&&["active","trialing"].includes(current.status))||grantActive;
      const {count:priorCount}=await admin.from("hacplus_subscriptions").select("id",{count:"exact",head:true}).eq("student_id",studentId);
      const trialEligible=!customer?.trial_used_at&&(priorCount??0)===0;
      return json({ok:true,premium,subscription:current,premium_grant:grantActive?(grantRows[0].expires_at):null,trial_eligible:trialEligible},200,headers);
    }

    const {data: customerRow,error: customerError} = await admin.from("hacplus_stripe_customers")
      .select("stripe_customer_id,trial_used_at").eq("student_id",studentId).maybeSingle();
    if (customerError) throw customerError;
    if (["billing_data","invoice_pdf","cancel","resume","change_plan","setup_intent","set_default_payment_method"].includes(action)) {
      if (!customerRow?.stripe_customer_id) return json({ok:false,error:"No Premium billing account exists yet."},404,headers);
      const customerId = customerRow.stripe_customer_id as string;
      const {data: rows,error: rowsError} = await admin.from("hacplus_subscriptions")
        .select("id,stripe_subscription_id,status,billing_interval,current_period_end,trial_end,cancel_at_period_end")
        .eq("student_id",studentId).order("updated_at",{ascending:false}).limit(10);
      if (rowsError) throw rowsError;
      const current = (rows ?? []).find((r: {status:string}) => ["active","trialing","past_due"].includes(r.status)) ?? (rows ?? [])[0] ?? null;
      if (action === "billing_data") {
        const [invoices, methods, customer] = await Promise.all([
          stripeGet("invoices?customer=" + encodeURIComponent(customerId) + "&limit=20"),
          stripeGet("payment_methods?customer=" + encodeURIComponent(customerId) + "&type=card&limit=20"),
          stripeGet("customers/" + encodeURIComponent(customerId)),
        ]);
        return json({ok:true,subscription:current,invoices:(invoices.data ?? []).map((x:Record<string,any>)=>({id:x.id,number:x.number,status:x.status,created:x.created,amount_paid:x.amount_paid,currency:x.currency,hosted_invoice_url:x.hosted_invoice_url,invoice_pdf:x.invoice_pdf,period_end:x.period_end})),payment_methods:(methods.data ?? []).map((x:Record<string,any>)=>({id:x.id,brand:x.card?.brand,last4:x.card?.last4,exp_month:x.card?.exp_month,exp_year:x.card?.exp_year})),default_payment_method:typeof customer.invoice_settings?.default_payment_method==="string"?customer.invoice_settings.default_payment_method:customer.invoice_settings?.default_payment_method?.id ?? null},200,headers);
      }
      if (action === "invoice_pdf") {
        const invoiceId = typeof body.invoice_id === "string" ? body.invoice_id : "";
        if (!/^in_[A-Za-z0-9]+$/.test(invoiceId)) return json({ok:false,error:"Choose a valid invoice."},400,headers);
        const invoice = await stripeGet("invoices/" + encodeURIComponent(invoiceId));
        const invoiceCustomer = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
        if (invoiceCustomer !== customerId || !invoice.invoice_pdf) return json({ok:false,error:"That invoice is not available for this account."},404,headers);
        const pdfResponse = await fetch(invoice.invoice_pdf);
        if (!pdfResponse.ok) throw new Error("Could not download the invoice PDF.");
        const bytes = new Uint8Array(await pdfResponse.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        return json({ok:true,filename:"HACplus-invoice-" + (invoice.number || invoiceId) + ".pdf",pdf_base64:btoa(binary)},200,headers);
      }
      if (action === "setup_intent") {
        const intent = await stripePost("setup_intents",new URLSearchParams({customer:customerId,usage:"off_session","automatic_payment_methods[enabled]":"true","metadata[hacplus_student_id]":studentId}));
        return json({ok:true,client_secret:intent.client_secret},200,headers);
      }
      if (action === "set_default_payment_method") {
        const methodId = typeof body.payment_method_id === "string" ? body.payment_method_id : "";
        if (!/^pm_[A-Za-z0-9]+$/.test(methodId)) return json({ok:false,error:"Choose a valid saved payment method."},400,headers);
        const method = await stripeGet("payment_methods/" + encodeURIComponent(methodId));
        if ((typeof method.customer === "string" ? method.customer : method.customer?.id) !== customerId) return json({ok:false,error:"That payment method does not belong to this account."},403,headers);
        await stripePost("customers/" + encodeURIComponent(customerId),new URLSearchParams({"invoice_settings[default_payment_method]":methodId}));
        if (current?.stripe_subscription_id && ["active","trialing","past_due"].includes(current.status)) {
          await stripePost("subscriptions/" + encodeURIComponent(current.stripe_subscription_id),new URLSearchParams({default_payment_method:methodId}));
        }
        return json({ok:true},200,headers);
      }
      if (!current?.stripe_subscription_id || !["active","trialing","past_due"].includes(current.status)) return json({ok:false,error:"There is no active subscription to change."},409,headers);
      const sub = await stripeGet("subscriptions/" + encodeURIComponent(current.stripe_subscription_id));
      if (action === "cancel" || action === "resume") {
        const updated = await stripePost("subscriptions/" + encodeURIComponent(current.stripe_subscription_id),new URLSearchParams({cancel_at_period_end:action==="cancel"?"true":"false"}));
        const patch={status:updated.status ?? current.status,cancel_at_period_end:updated.cancel_at_period_end===true,current_period_end:updated.items?.data?.[0]?.current_period_end?new Date(updated.items.data[0].current_period_end*1000).toISOString():current.current_period_end,updated_at:new Date().toISOString()};
        const {error}=await admin.from("hacplus_subscriptions").update(patch).eq("id",current.id);
        if(error) throw error;
        return json({ok:true,subscription:{...current,...patch}},200,headers);
      }
      if (action === "change_plan") {
        const interval = body.interval === "year" ? "year" : body.interval === "month" ? "month" : null;
        if (!interval) return json({ok:false,error:"Choose monthly or annual billing."},400,headers);
        const priceId = requiredEnv(interval === "month" ? "STRIPE_PRICE_MONTHLY" : "STRIPE_PRICE_ANNUAL");
        const itemId = sub.items?.data?.[0]?.id;
        if (!itemId) throw new Error("The current subscription item could not be found.");
        if (sub.items.data[0].price?.id === priceId) return json({ok:true,unchanged:true},200,headers);
        const updated = await stripePost("subscriptions/" + encodeURIComponent(current.stripe_subscription_id),new URLSearchParams({"items[0][id]":itemId,"items[0][price]":priceId,proration_behavior:"none",billing_cycle_anchor:"unchanged"}));
        const patch={stripe_price_id:priceId,billing_interval:interval,status:updated.status ?? current.status,cancel_at_period_end:updated.cancel_at_period_end===true,current_period_end:updated.items?.data?.[0]?.current_period_end?new Date(updated.items.data[0].current_period_end*1000).toISOString():current.current_period_end,updated_at:new Date().toISOString()};
        const {error}=await admin.from("hacplus_subscriptions").update(patch).eq("id",current.id);
        if(error) throw error;
        return json({ok:true,subscription:{...current,...patch}},200,headers);
      }
    }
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
    const offerSlug = typeof body.offer_slug === "string" ? body.offer_slug.trim().toLowerCase() : "";
    let campaignOffer:any = null;
    if (offerSlug) {
      if (promoCode) return json({ok:false,error:"A personalized offer cannot be combined with another promo code."},400,headers);
      const {data:offerPreview,error:previewError}=await admin.from("hacplus_campaign_links").select("offer_type").eq("slug",offerSlug).maybeSingle();
      if(previewError)throw previewError;
      if(!offerPreview)return json({ok:false,error:"This personalized offer could not be found."},404,headers);
      if(offerPreview.offer_type==="trial"&&!trialEligible)return json({ok:false,error:"This personalized trial is only available to new Premium subscribers."},409,headers);
      const {data:reserved,error:reserveError}=await admin.rpc("hac_reserve_campaign_offer",{p_slug:offerSlug,p_student_id:studentId});
      if(reserveError) return json({ok:false,error:reserveError.message||"This personalized offer could not be reserved."},409,headers);
      campaignOffer=reserved;
    }
    const params = new URLSearchParams({
      mode:"subscription",
      customer:customerId,
      "line_items[0][price]":priceId,
      "line_items[0][quantity]":"1",
      ui_mode:"embedded",
      return_url:`${appUrl()}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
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
    if (campaignOffer?.offer_type === "discount" && campaignOffer.stripe_coupon_id) {
      params.set("discounts[0][coupon]",campaignOffer.stripe_coupon_id);
      params.set("metadata[hacplus_campaign_offer_id]",campaignOffer.id);
      params.set("subscription_data[metadata][hacplus_campaign_offer_id]",campaignOffer.id);
    }
    if (campaignOffer?.offer_type === "trial") {
      params.set("subscription_data[trial_period_days]",String(campaignOffer.trial_days));
      params.set("metadata[hacplus_campaign_offer_id]",campaignOffer.id);
      params.set("subscription_data[metadata][hacplus_campaign_offer_id]",campaignOffer.id);
    } else if (action === "trial") params.set("subscription_data[trial_period_days]","14");
    const session = await stripePost("checkout/sessions",params);
    if(campaignOffer?.id) {
      const {error:reservationSaveError}=await admin.from("hacplus_campaign_redemptions")
        .update({stripe_checkout_session_id:session.id}).eq("offer_id",campaignOffer.id).eq("student_id",studentId).eq("status","pending");
      if(reservationSaveError)throw reservationSaveError;
    }
    return json({ok:true,client_secret:session.client_secret,trial_offered:action === "trial"||campaignOffer?.offer_type==="trial",campaign_offer:campaignOffer?{display_name:campaignOffer.display_name,offer_type:campaignOffer.offer_type}:null},200,headers);
  } catch (error) {
    console.error("HAC+ billing error:",error instanceof Error ? error.message : "unknown");
    return json({ok:false,error:error instanceof Error ? error.message : "Billing request failed."},500,headers);
  }
});