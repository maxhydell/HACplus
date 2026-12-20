import { createClient } from "npm:@supabase/supabase-js@2";

const allowed = new Set(["https://maxhydell.github.io"]);
function ipFrom(req: Request) {
  const raw = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for") || "";
  return raw.split(",")[0].trim().slice(0, 64);
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const cors = {
    "Access-Control-Allow-Origin": allowed.has(origin) ? origin : "https://maxhydell.github.io",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors });
  try {
    const body = await req.json();
    if (body?.event_type !== "page_view" || !["/HACplus/app/","/HACplus/"].includes(body?.page_path)) {
      return new Response(JSON.stringify({ ok: false }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
    }
    const ip = ipFrom(req);
    const ua = (req.headers.get("user-agent") || "").slice(0, 512);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    // Count one visit per IP/path per 30 minutes to reduce accidental refresh inflation.
    if (ip) {
      const { data: recent } = await admin.from("hacplus_events").select("id")
        .eq("event_type", "page_view").eq("ip_address", ip).eq("page_path", body.page_path)
        .gte("created_at", new Date(Date.now() - 30 * 60 * 1000).toISOString()).limit(1);
      if (recent?.length) return new Response(JSON.stringify({ ok: true, deduplicated: true }), { headers: { ...cors, "Content-Type": "application/json" } });
    }
    const { error } = await admin.rpc("hacplus_record_event", {
      p_event_type: "page_view", p_student_id: null, p_actor_email: null,
      p_ip_address: ip || null, p_user_agent: ua, p_page_path: body.page_path,
      p_metadata: { referrer: String(body.referrer || "").slice(0, 300) }
    });
    if (error) throw error;
    return new Response(JSON.stringify({ ok: true }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch {
    return new Response(JSON.stringify({ ok: false }), { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
  }
});
