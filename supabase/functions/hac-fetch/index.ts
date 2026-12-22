import { createClient } from "npm:@supabase/supabase-js@2";
import { HacError, HacSession, diagnoseLoginPage, fetchGrades, signIn, signOut } from "./hac.ts";

// Exact origins allowed to call this function from a browser. ALLOWED_ORIGIN (optional, comma-separated)
// adds more; the two HACplus private-test hosts are always included.
const ALLOWED_ORIGINS = [
  ...new Set([
    "https://hacplus.app",
    "https://www.hacplus.app",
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


const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
async function sha256(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
async function studentId(username: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(username.toUpperCase())));
  const b = bytes.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = hex(b);
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}

function requestIp(req: Request) {
  return (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0,64);
}
async function recordHacEvent(admin: ReturnType<typeof createClient>, req: Request, eventType: string, student: string | null, metadata: Record<string, unknown> = {}) {
  try {
    await admin.rpc("hacplus_record_event", {
      p_event_type: eventType, p_student_id: student, p_actor_email: null,
      p_ip_address: requestIp(req) || null, p_user_agent: req.headers.get("user-agent") || "",
      p_page_path: "/", p_metadata: metadata
    });
  } catch { /* Analytics must never interrupt grade access. */ }
}

async function publishSnapshot(admin: ReturnType<typeof createClient>, owner: string, payload: unknown, checkedAt: string) {
  const snapshotId = crypto.randomUUID();
  const json = JSON.stringify(payload);
  const digest = await sha256(json);
  const { error: insertError } = await admin.from("protected_snapshots").insert({
    snapshot_id: snapshotId, owner_id: owner, source_checked_at: checkedAt,
    payload, payload_sha256: digest
  });
  if (insertError) throw insertError;
  const { data: current } = await admin.from("protected_snapshot_head")
    .select("source_sequence").eq("owner_id", owner).maybeSingle();
  const sequence = Number(current?.source_sequence || 0) + 1;
  const { error: headError } = await admin.from("protected_snapshot_head").upsert({
    owner_id: owner, snapshot_id: snapshotId, source_checked_at: checkedAt, source_sequence: sequence
  }, { onConflict: "owner_id" });
  if (headError) throw headError;
}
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

  if (body.student_preferences === true) {
    const token = str(body.access_token, 256);
    if (!token || token.length < 40) return fail("UNAUTHORIZED", "Student session is missing.");
    const tokenHash = await sha256(token);
    const { data: access, error: accessError } = await admin.rpc("hac_resolve_student_access", { p_token_hash: tokenHash });
    const row = Array.isArray(access) ? access[0] : null;
    if (accessError || !row) return fail("UNAUTHORIZED", "Student session expired. Sign in again.");
    const { data: current, error: readError } = await admin.from("hac_student_preferences")
      .select("hidden_courses,seen_grades").eq("owner_id", row.student_id).maybeSingle();
    if (readError) return fail("UPSTREAM_ERROR", "Could not load course preferences.");
    const hidden = Array.isArray(body.hidden_courses)
      ? [...new Set(body.hidden_courses.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 180))].slice(0, 100)
      : (Array.isArray(current?.hidden_courses) ? current.hidden_courses : []);
    const seen = Array.isArray(body.seen_grades)
      ? [...new Set(body.seen_grades.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 500))].slice(-3000)
      : (Array.isArray(current?.seen_grades) ? current.seen_grades : []);
    if (Array.isArray(body.hidden_courses) || Array.isArray(body.seen_grades)) {
      const { error } = await admin.from("hac_student_preferences").upsert({
        owner_id: row.student_id, hidden_courses: hidden, seen_grades: seen, updated_at: new Date().toISOString()
      }, { onConflict: "owner_id" });
      if (error) {
        console.error("hac-fetch preferences save failed:", error.message);
        return fail("UPSTREAM_ERROR", "Could not save course preferences.");
      }
    }
    return reply({ ok: true, hidden_courses: hidden, seen_grades: seen });
  }



  // Background job: the cron secret is stored in Vault and never exposed to the browser.
  if (body.background_sync === true) {
    const supplied = req.headers.get("x-hac-cron-secret") ?? "";
    const { data: expected } = await admin.rpc("hac_get_cron_secret");
    if (!expected || supplied.length < 32 || supplied !== expected) return fail("UNAUTHORIZED", "Invalid scheduled job authorization.");
    const { data: rows, error: listError } = await admin.from("hac_student_access")
      .select("student_id,username").eq("enabled", true);
    if (listError) return fail("UPSTREAM_ERROR", "Could not load scheduled accounts.");
    let synced = 0, failed = 0;
    for (const row of rows ?? []) {
      const { data: saved } = await admin.rpc("hac_student_read_password", { p_student: row.student_id });
      const credential = Array.isArray(saved) ? saved[0] : null;
      if (!credential || credential.status !== "ok") { failed++; continue; }
      const session = new HacSession();
      try {
        await signIn(session, credential.username, credential.password);
        const grades = await fetchGrades(session, 500);
      const firstName = typeof grades.demographics?.name === "string" ? grades.demographics.name.trim().split(/\\s+/)[0] : "";
      if (firstName) await admin.from("hac_student_access").update({ first_name: firstName }).eq("student_id", row.student_id);
        const checkedAt = new Date().toISOString();
        await publishSnapshot(admin, row.student_id, { ...grades, fetched_at: checkedAt }, checkedAt);
        synced++;
      } catch (e) {
        failed++;
        if (e instanceof HacError && (e.code === "INVALID_CREDENTIALS" || e.code === "ACCOUNT_LOCKED")) {
          await admin.rpc("hac_student_set_status", { p_user: row.student_id, p_status: e.code === "INVALID_CREDENTIALS" ? "invalid" : "locked" });
        }
        console.error("hac-fetch hourly sync failed:", e instanceof HacError ? e.code : "unexpected");
      } finally { await signOut(session); }
    }
    return reply({ ok: true, synced, failed, checked_at: new Date().toISOString() });
  }


  if (body.refresh_saved === true) {
    const token = str(body.access_token, 256);
    if (!token || token.length < 40) return fail("UNAUTHORIZED", "Student session is missing.");
    const tokenHash = await sha256(token);
    const { data: access } = await admin.rpc("hac_resolve_student_access", { p_token_hash: tokenHash });
    const row = Array.isArray(access) ? access[0] : null;
    if (!row) return fail("UNAUTHORIZED", "Student session expired. Sign in again.");
    const { data: saved } = await admin.rpc("hac_student_read_password", { p_student: row.student_id });
    const credential = Array.isArray(saved) ? saved[0] : null;
    if (!credential || credential.status !== "ok") return fail("CREDENTIALS_NEED_UPDATE", "Your HAC password needs to be updated.");
    const session = new HacSession();
    try {
      await signIn(session, credential.username, credential.password);
      const grades = await fetchGrades(session, 500);
      const checkedAt = new Date().toISOString();
      await publishSnapshot(admin, row.student_id, { ...grades, fetched_at: checkedAt }, checkedAt);
      await recordHacEvent(admin, req, "student_refresh_success", row.student_id);
      return reply({ ok: true, fetched_at: checkedAt, ...grades });
    } catch (e) {
      if (e instanceof HacError) {
        if (e.code === "INVALID_CREDENTIALS" || e.code === "ACCOUNT_LOCKED") {
          await admin.rpc("hac_student_set_status", { p_user: row.student_id, p_status: e.code === "INVALID_CREDENTIALS" ? "invalid" : "locked" });
        }
        return fail(e.code, e.message);
      }
      return fail("UPSTREAM_ERROR", "Unexpected error talking to HAC.");
    } finally { await signOut(session); }
  }

  // Student access token allows the same student to reopen the cached dashboard without
  // retaining a Supabase user account. Only the SHA-256 token hash is stored.
  if (body.cached_snapshot === true || body.forget_student === true) {
    const token = str(body.access_token, 256);
    if (!token || token.length < 40) return fail("UNAUTHORIZED", "Student session is missing.");
    const tokenHash = await sha256(token);
    if (body.forget_student === true) {
      await admin.rpc("hac_disable_student", { p_token_hash: tokenHash });
      return reply({ ok: true, forgotten: true });
    }
    const { data: access } = await admin.rpc("hac_resolve_student_access", { p_token_hash: tokenHash });
    const row = Array.isArray(access) ? access[0] : null;
    if (!row) return fail("UNAUTHORIZED", "Student session expired. Sign in again.");
    const { data: head } = await admin.from("protected_snapshot_head")
      .select("snapshot_id,source_checked_at").eq("owner_id", row.student_id).maybeSingle();
    if (!head) return reply({ ok: true, cached: false, username: row.username });
    const { data: snap } = await admin.from("protected_snapshots")
      .select("payload,source_checked_at").eq("snapshot_id", head.snapshot_id).eq("owner_id", row.student_id).maybeSingle();
    if (!snap) return reply({ ok: true, cached: false, username: row.username });
    await recordHacEvent(admin, req, "page_view", row.student_id, { source: "dashboard_open" });
    return reply({ ok: true, cached: true, username: row.username, fetched_at: snap.source_checked_at, ...snap.payload });
  }

  // Verify credentials directly with HAC, then save them in Supabase Vault for hourly checks.
  if (body.student_login === true) {
    const username = str(body.username);
    const password = str(body.password, 256);
    const accessToken = str(body.access_token, 256);
    if (!username || !password || !accessToken || accessToken.length < 40 || !/^S?\d{5,12}$/i.test(username)) {
      return fail("BAD_REQUEST", "Enter a valid St. Johns HAC S# and password.");
    }
    // Do not lock a student out based on a username-only counter.
    // HAC itself remains the authority for invalid credentials and account lockouts.
    const session = new HacSession();
    try {
      await signIn(session, username, password);
      const grades = await fetchGrades(session, 500);
      const owner = await studentId(username);
      const tokenHash = await sha256(accessToken);
      const { error: accessError } = await admin.rpc("hac_upsert_student_access", {
        p_student_id: owner, p_username: username, p_token_hash: tokenHash
      });
      if (accessError) throw accessError;
      const firstName = typeof grades.demographics?.name === "string" ? grades.demographics.name.trim().split(/\s+/)[0] : "";
      if (firstName) await admin.from("hac_student_access").update({ first_name: firstName }).eq("student_id", owner);
      const { error: saveError } = await admin.rpc("hac_student_save_password", {
        p_user: owner, p_username: username, p_password: password
      });
      if (saveError) throw saveError;
      const checkedAt = new Date().toISOString();
      await publishSnapshot(admin, owner, { ...grades, fetched_at: checkedAt }, checkedAt);
      await recordHacEvent(admin, req, "student_login_success", owner);
      return reply({ ok: true, fetched_at: checkedAt, saved_password: true, ...grades });
    } catch (e) {
      if (e instanceof HacError) {
        console.error("hac-fetch student login failed:", e.code);
        return fail(e.code, e.message);
      }
      console.error("hac-fetch student login failed: unexpected");
      return fail("UPSTREAM_ERROR", "Unexpected error talking to HAC.");
    } finally { await signOut(session); }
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
