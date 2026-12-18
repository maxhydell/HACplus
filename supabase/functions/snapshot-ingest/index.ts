import postgres from "npm:postgres@3.4.7";

const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, private", "x-content-type-options": "nosniff" };
const reply = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers });
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$/;
const decimalPattern = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/;
const safeEqual = (a: string, b: string) => {
  const aa = new TextEncoder().encode(a), bb = new TextEncoder().encode(b);
  if (aa.length !== bb.length) return false;
  let diff = 0; for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
};
function validate(x: any) {
  const fail = () => { throw new Error("invalid"); };
  if (!x || Array.isArray(x) || typeof x !== "object") fail();
  const normalized = x.contract_version === "normalized-v1";
  if (Object.keys(x).some(k => !(normalized ? ["contract_version","snapshot_id","source_checked_at","source_sequence","courses"] : ["snapshot_id","source_checked_at","source_sequence","courses"]).includes(k))) fail();
  if (normalized) {
    if (!Array.isArray(x.courses) || x.courses.length < 1 || x.courses.length > 30) fail();
    const provenance = (v: any) => v && typeof v === "object" && !Array.isArray(v) &&
      Object.keys(v).every(k => ["value","provenance","precision"].includes(k)) &&
      ((v.provenance === "missing" && v.value === null && v.precision === null) ||
       ((v.provenance === "exact" || v.provenance === "rounded") && typeof v.value === "string" && decimalPattern.test(v.value) && Number.isInteger(v.precision) && v.precision >= 0 && v.precision <= 6 && (v.value.split(".")[1] || "").length === v.precision));
    for (const c of x.courses) {
      if (!c || Array.isArray(c) || typeof c !== "object" || Object.keys(c).some(k => !["id","name","grade","weights","assignments"].includes(k)) || typeof c.id !== "string" || !idPattern.test(c.id) || typeof c.name !== "string" || !c.name.trim() || c.name.length > 90 || !provenance(c.grade) || !Array.isArray(c.assignments) || c.assignments.length > 250) fail();
      for (const a of c.assignments) if (!a || Array.isArray(a) || typeof a !== "object" || Object.keys(a).some(k => !["id","name","category","score"].includes(k)) || typeof a.id !== "string" || !idPattern.test(a.id) || typeof a.name !== "string" || !a.name.trim() || a.name.length > 120 || typeof a.category !== "string" || !a.category.trim() || a.category.length > 50 || !a.score || Array.isArray(a.score) || typeof a.score !== "object" || Object.keys(a.score).some(k => !["earned","possible"].includes(k)) || !provenance(a.score.earned) || !provenance(a.score.possible)) fail();
    }
  } else if (Object.keys(x).some(k => !["snapshot_id","source_checked_at","source_sequence","courses"].includes(k))) fail();
  if (typeof x.snapshot_id !== "string" || !idPattern.test(x.snapshot_id)) fail();
  if (typeof x.source_checked_at !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x.source_checked_at) || !Number.isFinite(Date.parse(x.source_checked_at))) fail();
  if (x.source_sequence !== undefined && (!Number.isSafeInteger(x.source_sequence) || x.source_sequence < 1)) fail();
  if (!Array.isArray(x.courses) || x.courses.length < 1 || x.courses.length > 30) fail();
  const ids = new Set();
  if (!normalized) for (const c of x.courses) {
    if (!c || Array.isArray(c) || typeof c !== "object" || Object.keys(c).some(k => !["id","name","grade","weights","assignments"].includes(k))) fail();
    if (typeof c.id !== "string" || !idPattern.test(c.id) || ids.has(c.id)) fail(); ids.add(c.id);
    if (typeof c.name !== "string" || !/^\s*(Sample|Synthetic) [A-Za-z0-9][A-Za-z0-9 ._-]{0,65}$/i.test(c.name)) fail();
    if (!c.grade || Array.isArray(c.grade) || Object.keys(c.grade).some(k => !["value","precision"].includes(k))) fail();
    if (c.grade.value === null ? c.grade.precision !== null : !(typeof c.grade.value === "string" && decimalPattern.test(c.grade.value) && Number.isInteger(c.grade.precision) && c.grade.precision >= 0 && c.grade.precision <= 6 && (c.grade.value.split(".")[1] || "").length === c.grade.precision)) fail();
    if (c.weights !== undefined && (!c.weights || Array.isArray(c.weights) || typeof c.weights !== "object" || Object.keys(c.weights).length < 1 || Object.keys(c.weights).length > 20 || Object.entries(c.weights).some(([k,v]) => !k.trim() || k.length > 50 || typeof v !== "string" || !/^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/.test(v)))) fail();
    if (!Array.isArray(c.assignments) || c.assignments.length > 250) fail();
    const aIds = new Set();
    for (const a of c.assignments) {
      if (!a || Array.isArray(a) || typeof a !== "object" || Object.keys(a).some(k => !["id","name","category","score"].includes(k))) fail();
      if (typeof a.id !== "string" || !idPattern.test(a.id) || aIds.has(a.id)) fail(); aIds.add(a.id);
      if (typeof a.name !== "string" || !/^\s*(Sample|Synthetic) [A-Za-z0-9][A-Za-z0-9 ._-]{0,85}$/i.test(a.name)) fail();
      if (typeof a.category !== "string" || !a.category.trim() || a.category.length > 50) fail();
      if (a.score !== null && (!a.score || Array.isArray(a.score) || typeof a.score !== "object" || Object.keys(a.score).some(k => !["earned","possible","precision"].includes(k)) || !decimalPattern.test(a.score.earned) || !decimalPattern.test(a.score.possible) || !Number.isInteger(a.score.precision) || a.score.precision < 0 || a.score.precision > 6 || (a.score.earned.split(".")[1] || "").length !== a.score.precision || (a.score.possible.split(".")[1] || "").length !== a.score.precision || Number(a.score.possible) <= 0 || Number(a.score.earned) > Number(a.score.possible))) fail();
    }
  }
  return x;
}
Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const token = Deno.env.get("SNAPSHOT_WRITER_TOKEN") || "";
  const databaseUrl = Deno.env.get("SNAPSHOT_WRITER_DATABASE_URL") || "";
  const owner = Deno.env.get("SNAPSHOT_OWNER_UUID") || "";
  if (!token || token.startsWith("REPLACE_") || !databaseUrl || databaseUrl.startsWith("REPLACE_") || !owner || owner.startsWith("REPLACE_")) return reply(503, { error: "writer_not_configured" });
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ") || !safeEqual(auth.slice(7), token)) return reply(401, { error: "unauthorized" });
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return reply(415, { error: "unsupported_media_type" });
  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > 262144) return reply(413, { error: "invalid_snapshot" });
  let payload: any;
  try {
    const raw = await req.text();
    if (!raw || new TextEncoder().encode(raw).byteLength > 262144) return reply(413, { error: "invalid_snapshot" });
    const parsed = JSON.parse(raw);
    if (parsed?.contract_version === "normalized-v1" && Deno.env.get("NORMALIZED_CONTRACT_ENABLED") !== "true") return reply(403, { error: "normalized_contract_disabled" });
    payload = validate(parsed);
  } catch { return reply(400, { error: "invalid_snapshot" }); }
  const canonical = JSON.stringify({ courses: payload.courses });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const hash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,"0")).join("");
  let sql;
  try {
    sql = postgres(databaseUrl, { max: 1, idle_timeout: 10, connect_timeout: 10, prepare: false, ssl: "require" });
    const rows = await sql`select public.accept_protected_snapshot(
      ${owner}::uuid, ${payload.snapshot_id}, ${payload.source_checked_at}::timestamptz,
      ${payload.source_sequence ?? null}::bigint, ${JSON.stringify({ courses: payload.courses })}::jsonb, ${hash}
    ) as result`;
    const result = rows[0]?.result;
    if (result === "accepted") return reply(201, { accepted: true, snapshot_id: payload.snapshot_id });
    if (result === "duplicate" || result === "duplicate_id") return reply(200, { accepted: false, reason: "duplicate" });
    if (result === "stale") return reply(409, { accepted: false, reason: "stale" });
    if (result === "ordering_mode_mismatch") return reply(409, { accepted: false, reason: "ordering_mode_mismatch" });
    return reply(403, { error: "writer_not_authorized" });
  } catch {
    return reply(503, { error: "snapshot_not_saved" });
  } finally {
    if (sql) await sql.end({ timeout: 2 }).catch(() => undefined);
  }
});
