import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigin = "https://maxhydell.github.io";
const headers = (req: Request) => ({
  "Access-Control-Allow-Origin": req.headers.get("Origin") === allowedOrigin ? allowedOrigin : "null",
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
function date(value: unknown) {
  if (typeof value !== "number" || value <= 0) return null;
  return new Date(value * 1000).toISOString();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(req) });
  if (req.headers.get("Origin") && req.headers.get("Origin") !== allowedOrigin) return json(req, { ok: false, error: "Origin not allowed." }, 403);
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
    if (!["cancel", "resume_cancel", "portal"].includes(action) || typeof body.id !== "string") {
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
        return_url: "https://maxhydell.github.io/HACplus/admin/",
      }));
      return json(req, { ok: true, url: portal.url });
    }
    if (!row.stripe_subscription_id) return json(req, { ok: false, error: "This record has no Stripe subscription." }, 409);
    if (action === "cancel" && !["active", "trialing"].includes(row.status)) return json(req, { ok: false, error: "Only active or trial subscriptions can be scheduled for cancellation." }, 409);
    const cancelAtPeriodEnd = action === "cancel";
    const updated = await stripePost(`subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`,
      new URLSearchParams({ cancel_at_period_end: String(cancelAtPeriodEnd) }));
    const patch = {
      cancel_at_period_end: updated.cancel_at_period_end === true,
      current_period_end: date(updated.current_period_end),
      trial_end: date(updated.trial_end),
      canceled_at: date(updated.canceled_at),
      ended_at: date(updated.ended_at),
      updated_at: new Date().toISOString(),
    };
    const { error: saveError } = await service.from("hacplus_subscriptions").update(patch).eq("id", row.id);
    if (saveError) throw saveError;
    const { error: auditError } = await service.from("hacplus_events").insert({
      event_type: "admin_action",
      actor_email: email,
      student_id: row.student_id,
      metadata: { action: cancelAtPeriodEnd ? "subscription_cancel_at_period_end" : "subscription_resume", subscription_ref: String(row.id).slice(0, 8) },
      created_at: new Date().toISOString(),
    });
    if (auditError) console.error("Admin subscription audit write failed");
    return json(req, { ok: true, cancel_at_period_end: patch.cancel_at_period_end });
  } catch (error) {
    console.error("Admin billing request failed", error instanceof Error ? error.message : "unknown");
    return json(req, { ok: false, error: error instanceof Error ? error.message : "Subscription request failed." }, 500);
  }
});
