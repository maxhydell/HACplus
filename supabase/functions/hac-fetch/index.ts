import { createClient } from "npm:@supabase/supabase-js@2";
import { HacError, HacSession, diagnoseLoginPage, fetchGrades, signIn, signOut } from "./hac.ts";

// Exact origins allowed to call this function from a browser. ALLOWED_ORIGIN (optional, comma-separated)
// adds more; the two HACplus private-test hosts are always included.
const ALLOWED_ORIGINS = [
  ...new Set([
    "https://hacplus-private-access.pages.dev",
    "https://maxhydell.github.io",
    ...(Deno.env.get("ALLOWED_ORIGIN") ?? "").split(",").map((o) => o.trim()).filter(Boolean),
  ]),
];
const corsFor = (req: Request) => {
  const origin = req.headers.get("Origin") ?? "";
  return {
    // Echo only an exact allowed origin; anything else gets the first one, which the browser will reject.
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
};
const STATUS: Record<string, number> = {
  BAD_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, METHOD_NOT_ALLOWED: 405,
  NO_CREDENTIALS: 400, CREDENTIALS_NEED_UPDATE: 409,
  INVALID_CREDENTIALS: 422, ACCOUNT_LOCKED: 423, CAPTCHA_REQUIRED: 409,
  UNEXPECTED_LOGIN_PAGE: 502, SESSION_EXPIRED: 502, UPSTREAM_ERROR: 502, RATE_LIMITED: 429,
};
const str = (v: unknown, max = 128) =>
  typeof v === "string" && v.length > 0 && v.length <= max ? v : null;

Deno.serve(async (req) => {
  const CORS = corsFor(req);
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  const fail = (code: string, message: string) =>
    reply({ ok: false, error: { code, message } }, STATUS[code] ?? 500);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return fail("BAD_REQUEST", "Body must be JSON."); }

  // Verify the student's S# and password directly with HAC. Never persist the password.
  if (body.student_login === true) {
    const username = str(body.username);
    const password = str(body.password, 256);
    if (!username || !password || !/^S?\\d{5,12}$/i.test(username)) {
      return fail("BAD_REQUEST", "Enter a valid St. Johns HAC S# and password.");
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(username.toUpperCase()));
    const rateKey = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const { data: allowed, error: rateError } = await admin.rpc("hac_check_student_login_rate", { p_key: rateKey });
    if (rateError || allowed !== true) return fail("RATE_LIMITED", "Too many sign-in attempts. Wait 15 minutes.");
    const session = new HacSession();
    try {
      await signIn(session, username, password);
      const limit = typeof body.recent_limit === "number" && body.recent_limit > 0
        ? Math.min(Math.floor(body.recent_limit), 100) : 100;
      const grades = await fetchGrades(session, limit);
      return reply({ ok: true, fetched_at: new Date().toISOString(), ...grades });
    } catch (e) {
      if (e instanceof HacError) {
        console.error("hac-fetch student login failed:", e.code);
        return fail(e.code, e.message);
      }
      console.error("hac-fetch student login failed: unexpected");
      return fail("UPSTREAM_ERROR", "Unexpected error talking to HAC.");
    } finally {
      await signOut(session);
    }
  }

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\\s+/i, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  const user = auth?.user;
  if (!user) return fail("UNAUTHORIZED", "Sign in to HACplus first.");
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: isOwner } = await asUser.rpc("bridge_is_owner", { candidate: user.id });
  if (isOwner !== true) return fail("FORBIDDEN", "This account is not allowed to use HAC sign-in.");

  if (body.forget_password === true) {
    await admin.rpc("hac_delete_password", { p_user: user.id });
    return reply({ ok: true, forgotten: true });
  }

  if (body.diagnose === true) {
    // Reads only the public login page. No credentials are used or needed.
    try {
      return reply({ ok: true, diagnose: await diagnoseLoginPage(new HacSession()) });
    } catch (e) {
      if (e instanceof HacError) return fail(e.code, e.message);
      return fail("UPSTREAM_ERROR", "Could not load the HAC login page.");
    }
  }

  let username = str(body.username);
  let password = str(body.password, 256);
  let usedStored = false;

  if (!password) {
    const { data } = await admin.rpc("hac_read_password", { p_user: user.id });
    const row = Array.isArray(data) ? data[0] : null;
    if (!row) return fail("NO_CREDENTIALS", "Send username and password, or save them first.");
    if (row.status !== "ok") {
      // Prevents repeated bad logins that could lock the account.
      return fail("CREDENTIALS_NEED_UPDATE", "Saved HAC credentials were rejected. Send a new password.");
    }
    username = row.username;
    password = row.password;
    usedStored = true;
  }
  if (!username) return fail("BAD_REQUEST", "username is required.");

  const limit = typeof body.recent_limit === "number" && body.recent_limit > 0
    ? Math.min(Math.floor(body.recent_limit), 100)
    : 20;

  const session = new HacSession();
  try {
    await signIn(session, username, password); // exactly one login attempt
    const grades = await fetchGrades(session, limit);

    let saved = false;
    if (!usedStored && body.save_password === true) {
      const { error } = await admin.rpc("hac_save_password", {
        p_user: user.id, p_username: username, p_password: password,
      });
      saved = !error;
    }
    return reply({ ok: true, fetched_at: new Date().toISOString(), saved_password: saved, ...grades });
  } catch (e) {
    if (e instanceof HacError) {
      if (usedStored && (e.code === "INVALID_CREDENTIALS" || e.code === "ACCOUNT_LOCKED")) {
        await admin.rpc("hac_set_status", {
          p_user: user.id,
          p_status: e.code === "INVALID_CREDENTIALS" ? "invalid" : "locked",
        });
      }
      console.error("hac-fetch failed:", e.code); // code only, never request data
      return fail(e.code, e.message);
    }
    console.error("hac-fetch failed: unexpected");
    return fail("UPSTREAM_ERROR", "Unexpected error talking to HAC.");
  } finally {
    await signOut(session); // closes the HAC session
  }
});
