import { parse, type HTMLElement } from "npm:node-html-parser@6";

export type HacErrorCode =
  | "INVALID_CREDENTIALS" | "ACCOUNT_LOCKED" | "CAPTCHA_REQUIRED"
  | "UNEXPECTED_LOGIN_PAGE" | "SESSION_EXPIRED" | "UPSTREAM_ERROR";

export class HacError extends Error {
  constructor(public code: HacErrorCode, message: string) {
    super(message);
  }
}

const HOST = "homeaccesscenter.stjohns.k12.fl.us"; // the address HAC itself uses
const ALT_HOST = "homeaccess.stjohns.k12.fl.us"; // older address; redirects to it are also allowed
const LOGIN = `https://${HOST}/HomeAccess/Account/LogOn`;
const LOGOFF = `https://${HOST}/HomeAccess/Account/LogOff`;
const GRADES = `https://${HOST}/HomeAccess/Classes/Classwork`;
const COURSE_GRADES = `https://${HOST}/HomeAccess/Content/Student/Assignments.aspx`;
const DEMOGRAPHIC = `https://${HOST}/HomeAccess/Registration/Demographic`;

const UA = "Mozilla/5.0 (compatible; HACplus/1.0)";
const MAX_REDIRECTS = 6; // a cap on redirect hops, not a retry

const clean = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string };
type Page = { url: string; status: number; html: string };

/** Cookie-keeping fetch that follows redirects manually and only ever talks to HAC's host. */
export class HacSession {
  private jar = new Map<string, string>();

  private store(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(";")[0];
      const i = pair.indexOf("=");
      if (i < 1) continue;
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (value === "" || /expires=Thu, 01 Jan 1970/i.test(line)) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }

  async fetch(url: string, init: FetchInit = {}): Promise<Page> {
    let current = url;
    let method = init.method ?? "GET";
    let body = init.body;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const h = new URL(current).host;
      if (h !== HOST && h !== ALT_HOST) {
        throw new HacError("UPSTREAM_ERROR", "Unexpected redirect target.");
      }
      const headers = new Headers(init.headers);
      headers.set("User-Agent", UA);
      headers.set("Cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
      const res = await fetch(current, {
        method, headers, body, redirect: "manual", signal: AbortSignal.timeout(15_000),
      });
      this.store(res);
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.body?.cancel();
        current = new URL(loc, current).toString();
        method = "GET";
        body = undefined;
        continue;
      }
      return { url: current, status: res.status, html: await res.text() };
    }
    throw new HacError("UPSTREAM_ERROR", "Too many redirects.");
  }
}

const hasCaptcha = (root: HTMLElement) =>
  !!root.querySelector(
    ".g-recaptcha, [data-sitekey], iframe[src*='recaptcha'], iframe[src*='hcaptcha'], [name='g-recaptcha-response']",
  );

/** One login attempt. Never retried. */
export async function signIn(s: HacSession, username: string, password: string): Promise<void> {
  const page = await s.fetch(LOGIN);
  if (page.status !== 200) throw new HacError("UPSTREAM_ERROR", `Login page returned HTTP ${page.status}.`);
  const root = parse(page.html);
  if (hasCaptcha(root)) throw new HacError("CAPTCHA_REQUIRED", "HAC is asking for a CAPTCHA.");

  // Every hidden field: __VIEWSTATE, __VIEWSTATEGENERATOR, __EVENTVALIDATION (WebForms)
  // and/or __RequestVerificationToken (MVC), plus any district flags.
  const form = new URLSearchParams();
  for (const el of root.querySelectorAll("input[type=hidden]")) {
    const name = el.getAttribute("name");
    if (name) form.set(name, el.getAttribute("value") ?? "");
  }
  if (!form.has("__RequestVerificationToken") && !form.has("__VIEWSTATE")) {
    throw new HacError("UNEXPECTED_LOGIN_PAGE", "Login form has no verification fields.");
  }
  const db = root.querySelector("select[name=Database] option[selected]") ??
    root.querySelector("select[name=Database] option");
  if (!form.has("Database") && db) form.set("Database", db.getAttribute("value") ?? "");

  // St. Johns HAC is an ASP.NET MVC form. Its tempUN/tempPW inputs are hidden
  // decoys used by the page's JavaScript; never select credentials by input type.
  // Bind to the exact named fields confirmed in the district's saved login HTML.
  const loginForm = root.querySelector("form[action*='LogOn']");
  if (!loginForm) {
    throw new HacError("UNEXPECTED_LOGIN_PAGE", "HAC login form was not found.");
  }
  const userInput = loginForm.querySelector('input[name="LogOnDetails.UserName"]');
  const passwordInput = loginForm.querySelector('input[name="LogOnDetails.Password"]');
  if (!userInput || !passwordInput || !form.has("__RequestVerificationToken")) {
    throw new HacError("UNEXPECTED_LOGIN_PAGE", "HAC login form is missing its expected username, password, or verification token fields.");
  }

  // Preserve all hidden fields from this fresh GET (including district settings,
  // anti-forgery token, and any future server-issued hidden values).
  form.set("LogOnDetails.UserName", username);
  form.set("LogOnDetails.Password", password);
  // These CSS-hidden controls are still successful form controls in the browser.
  // Submit them empty; they are not the real credential fields.
  form.set("tempUN", "");
  form.set("tempPW", "");
  // The district form uses this submit control. Its value is currently empty.
  const submit = loginForm.querySelector('button[name="login"], input[name="login"]');
  if (submit) form.set("login", submit.getAttribute("value") ?? "");
  if (!form.has("VerificationOption")) form.set("VerificationOption", "UsernamePassword");

  const action = loginForm.getAttribute("action");
  const result = await s.fetch(new URL(action ?? LOGIN, page.url).toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: LOGIN,
      Origin: `https://${HOST}`,
    },
    body: form.toString(),
  });

  const after = parse(result.html);
  if (hasCaptcha(after)) throw new HacError("CAPTCHA_REQUIRED", "HAC is asking for a CAPTCHA.");

  // The login page always contains the hidden tempPW decoy. Detect only the
  // real credential field or a final LogOn URL, never any password input.
  const stillOnLogin = !!after.querySelector('input[name="LogOnDetails.Password"]') ||
    (!!after.querySelector('form[action*="LogOn"]') && /\/Account\/LogOn/i.test(new URL(result.url).pathname));
  if (!stillOnLogin) return;

  const msg = clean(
    after.querySelectorAll(".sg-logon-error, .validation-summary-errors, .field-validation-error, [id$='lblError']")
      .map((e) => e.text).join(" "),
  );
  // Lockout is checked first: lock messages can also contain "incorrect".
  if (/lock|too many|disabled|suspend/i.test(msg)) {
    throw new HacError("ACCOUNT_LOCKED", "HAC reports the account is locked.");
  }
  if (/incorrect|invalid|not (valid|recogni[sz]ed|found)|failed/i.test(msg)) {
    throw new HacError("INVALID_CREDENTIALS", "Username or password was rejected by HAC.");
  }
  throw new HacError("UNEXPECTED_LOGIN_PAGE", "Login did not complete and no known error was shown.");
}

/** Describes the public login page without any credentials: field NAMES and types only, never values. */
export async function diagnoseLoginPage(s: HacSession) {
  const page = await s.fetch(LOGIN);
  const root = parse(page.html);
  const forms = root.querySelectorAll("form").slice(0, 5).map((f) => ({
    action: f.getAttribute("action") ?? "",
    method: (f.getAttribute("method") ?? "get").toLowerCase(),
    inputs: f.querySelectorAll("input,select,button").slice(0, 40).map((el) => ({
      tag: el.tagName.toLowerCase(),
      name: el.getAttribute("name") ?? "",
      type: el.getAttribute("type") ?? "",
    })),
  }));
  return { status: page.status, finalPath: new URL(page.url).pathname, captcha: hasCaptcha(root), forms };
}

export async function signOut(s: HacSession): Promise<void> {
  try { await s.fetch(LOGOFF); } catch { /* best effort */ }
}

// ---------- parsing ----------

/** Keeps the displayed text; `value` is set only when the text is a plain number (optional %). */
export type Measure = { raw: string; value: number | null; kind: "numeric" | "blank" | "code" };

function measure(rawIn: string): Measure {
  const raw = clean(rawIn);
  if (raw === "") return { raw, value: null, kind: "blank" };
  if (/^-?\d+(\.\d+)?%?$/.test(raw)) return { raw, value: Number(raw.replace("%", "")), kind: "numeric" };
  return { raw, value: null, kind: "code" }; // e.g. "M", "X": kept as-is, never interpreted
}

function isoDate(raw: string): string | null {
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

export type Assignment = {
  name: string;
  category: string;
  dateDue: { raw: string; iso: string | null };
  dateAssigned: { raw: string; iso: string | null };
  score: Measure;
  totalPoints: Measure;
  percentage: Measure; // as displayed by HAC, never computed here
  weightedScore?: Measure;
  weightedTotalPoints?: Measure;
  weight?: Measure;
};
export type Course = {
  name: string;
  average: Measure;
  assignmentCount: number;
  assignments: Assignment[];
  weights?: Record<string, number>;
  categorySummary?: Record<string, { average: Measure; weight: Measure; studentPoints: Measure; maximumPoints: Measure; categoryPoints: Measure }>;
  gradeBreakdown?: {
    available: boolean;
    formative: { label: string; average: number | null; weight: number | null; assignments: number };
    summative: { label: string; average: number | null; weight: number | null; assignments: number };
    calculatedAverage: number | null;
    sourceAverage: Measure;
    difference: number | null;
    note: string;
  };
};

type GradeBucket = { earned: number; possible: number; count: number };

function calculateGradeBreakdown(assignments: Assignment[], sourceAverage: Measure, weights: Record<string, number>) {
  const formative: GradeBucket = { earned: 0, possible: 0, count: 0 };
  const summative: GradeBucket = { earned: 0, possible: 0, count: 0 };
  for (const assignment of assignments) {
    const category = normalizeCategory(assignment.category);
    const bucket = (category === "fa" || category.startsWith("formative")) ? formative
      : (category === "sa" || category.startsWith("summative")) ? summative
      : null;
    if (!bucket) continue;
    const multiplier = assignment.weight?.value ?? 1;
    if (multiplier <= 0) continue; // HAC Weight=0 is dropped/exempt work.
    const earned = assignment.weightedScore?.value ??
      (assignment.score.value === null ? null : assignment.score.value * multiplier);
    const possible = assignment.weightedTotalPoints?.value ??
      (assignment.totalPoints.value === null ? null : assignment.totalPoints.value * multiplier);
    if (earned === null || possible === null || possible <= 0) continue;
    bucket.earned += earned;
    bucket.possible += possible;
    bucket.count += 1;
  }
  const formativeAverage = formative.possible > 0 ? 100 * formative.earned / formative.possible : null;
  const summativeAverage = summative.possible > 0 ? 100 * summative.earned / summative.possible : null;
  const formativeWeight = Number.isFinite(weights.formative) ? weights.formative : null;
  const summativeWeight = Number.isFinite(weights.summative) ? weights.summative : null;
  const hasBoth = formativeAverage !== null && summativeAverage !== null;
  const calculatedAverage = hasBoth && formativeWeight !== null && summativeWeight !== null
    ? (formativeAverage * formativeWeight + summativeAverage * summativeWeight) / 100
    : null;
  const sourceValue = sourceAverage.value;
  return {
    available: hasBoth && formativeWeight !== null && summativeWeight !== null,
    formative: {
      label: "Formative",
      average: formativeAverage === null ? null : Math.round(formativeAverage * 100) / 100,
      weight: formativeWeight,
      assignments: formative.count,
    },
    summative: {
      label: "Summative",
      average: summativeAverage === null ? null : Math.round(summativeAverage * 100) / 100,
      weight: summativeWeight,
      assignments: summative.count,
    },
    calculatedAverage: calculatedAverage === null ? null : Math.round(calculatedAverage * 100) / 100,
    sourceAverage,
    difference: calculatedAverage !== null && sourceValue !== null
      ? Math.round((calculatedAverage - sourceValue) * 100) / 100
      : null,
    note: calculatedAverage !== null
      ? "Calculated from HAC weighted assignment points, excluding zero-weight assignments, using the category weights reported by HAC."
      : "A weighted comparison is unavailable until HAC provides scored assignments and category weights for both categories.",
  };
}
function normalizeCategory(value: string) {
  return clean(value).toLowerCase().replace(/\\s+/g, " ");
}



// Transcript GPA reflects completed semesters; the current semester is not included.
function parseTranscript(html: string) {
  const root = parse(html), rows = root.querySelectorAll("tr");
  const findRow = (label: RegExp) => {
    for (const row of rows) {
      const cells = row.querySelectorAll("th,td").map(cell => clean(cell.text)), text = clean(row.text);
      if (!label.test(text)) continue;
      const gpa = cells.find(cell => /^\d+\.\d{1,4}$/.test(cell));
      const rank = cells.find(cell => /^\d+\s*\/\s*\d+$/.test(cell));
      const fallback = text.match(/(\d+\.\d{1,4})\s+(\d+\s*\/\s*\d+)/);
      return { value: gpa ?? fallback?.[1] ?? null, rank: rank ?? fallback?.[2]?.replace(/\s+/g, " ") ?? null };
    }
    return { value: null, rank: null };
  };
  const weightedEl = root.querySelector("#plnMain_rpTranscriptGroup_lblGPACum1");
  const unweightedEl = root.querySelector("#plnMain_rpTranscriptGroup_lblGPACum2");
  const weightedRankEl = root.querySelector("#plnMain_rpTranscriptGroup_lblGPARank1");
  const unweightedRankEl = root.querySelector("#plnMain_rpTranscriptGroup_lblGPARank2");
  const weightedFallback = findRow(/\bweighted\s+gpa\b/i), unweightedFallback = findRow(/unweighted\s+gpa/i);
  const groups = root.querySelectorAll("td.sg-transcript-group");
  const years = groups.map((group, index) => {
    const tables = group.querySelectorAll("table"), header = tables[0], coursesTable = tables[1], creditsTable = tables[2];
    const byId = (id: string) => clean(group.querySelector("#" + id + "_" + index)?.text);
    const courses = (coursesTable?.querySelectorAll("tr.sg-asp-table-data-row") ?? []).map(row => {
      const cells = row.querySelectorAll("td").map(cell => clean(cell.text));
      if (cells.length < 6) return null;
      return { courseCode: cells[0], courseName: cells[1], sem1Grade: cells[2], sem2Grade: cells[3], finalGrade: cells[4], courseCredits: cells[5], shouldAdd: cells[0].substring(0, 2) !== "EA" && (cells[2] !== "" || cells[3] !== "") };
    }).filter(Boolean);
    return { yearsAttended: byId("plnMain_rpTranscriptGroup_lblYearValue") || clean(header?.text.match(/\d{4}\s*-\s*\d{4}/)?.[0]), gradeLevel: byId("plnMain_rpTranscriptGroup_lblGradeValue"), building: byId("plnMain_rpTranscriptGroup_lblBuildingValue"), totalCredits: byId("plnMain_rpTranscriptGroup_LblTCreditValue") || clean(creditsTable?.text), courses };
  });
  return {
    weighted: { value: clean(weightedEl?.text) || weightedFallback.value, rank: clean(weightedRankEl?.text) || weightedFallback.rank },
    unweighted: { value: clean(unweightedEl?.text) || unweightedFallback.value, rank: clean(unweightedRankEl?.text) || unweightedFallback.rank },
    years, source: "HAC official transcript",
    gpaScope: "HAC cumulative GPA from completed transcript coursework; current in-progress semester excluded",
  };
}

export function parseDemographics(html: string) {
  const root = parse(html);
  const text = clean(root.text).replace(/\s*:\s*/g, ":");
  const labels = ["Student ID","Student Name","Birth Date","House/Team","Counselor","Building","Gender","Calendar","Grade","Language","Comm Service Hours - Volunteer","Comm Service Hours - Paid"];
  const values: Record<string,string> = {};
  const lower = text.toLowerCase();
  for (const label of labels) {
    const key = label.toLowerCase() + ":";
    const at = lower.indexOf(key);
    if (at < 0) { values[label] = ""; continue; }
    const from = at + key.length;
    let to = text.length;
    for (const other of labels) {
      if (other === label) continue;
      const next = lower.indexOf(other.toLowerCase() + ":", from);
      if (next >= 0 && next < to) to = next;
    }
    const extra = lower.indexOf("additional information", from);
    if (extra >= 0 && extra < to) to = extra;
    const fieldValue = clean(text.slice(from, to));
    // HAC's paid-hours field can be followed by unrelated page text and inline scripts.
    // Keep only the numeric value immediately following the service-hours label.
    if (label === "Comm Service Hours - Volunteer" || label === "Comm Service Hours - Paid") {
      values[label] = fieldValue.match(/^\s*(\d+(?:\.\d+)?)/)?.[1] || "";
    } else {
      values[label] = fieldValue;
    }
  }
  const studentId = values["Student ID"] || "";
  const rawName = values["Student Name"] || "";
  return {
    available: !!(studentId || rawName || values["Birth Date"]),
    studentId,
    name: rawName ? rawName.replace(/^([^,]+),\s*(.+)$/, "$2 $1") : "",
    birthDate: values["Birth Date"] || "",
    houseTeam: values["House/Team"] || "",
    counselor: values["Counselor"] || "",
    building: values["Building"] || "",
    gender: values["Gender"] || "",
    calendar: values["Calendar"] || "",
    grade: values["Grade"] || "",
    language: values["Language"] || "",
    volunteerHours: values["Comm Service Hours - Volunteer"] || "",
    paidHours: values["Comm Service Hours - Paid"] || "",
  };
}

function parseAttendance(html: string) {
  const root = parse(html);
  const calendar = root.querySelector("#plnMain_cldAttendance");
  const result = new Map<string, { date: string; code: string; type: string; description: string; course: string; arrival_time?: string }>();
  if (calendar) {
    const calendarText = clean(calendar.text);
    const monthMatch = calendarText.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i);
    const monthNames = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    const month = monthMatch ? monthNames.findIndex(x => x.toLowerCase() === monthMatch[1].toLowerCase()) : -1;
    const year = monthMatch ? Number(monthMatch[2]) : 0;
    for (const node of calendar.querySelectorAll("[aria-label]")) {
      const label = clean(node.getAttribute("aria-label") ?? "");
      const day = label.match(/^(\d{1,2})(?:,|\s|$)/);
      if (!day || month < 0 || !year) continue;
      const date = String(year) + "-" + String(month + 1).padStart(2,"0") + "-" + String(Number(day[1])).padStart(2,"0");
      const records = [...label.matchAll(/Attendance:\s*([^,]+?)(?=,\s*(?:period:|Attendance:|Arrive Time:)|$)/gi)];
      const arrival = label.match(/Arrive Time:\s*(\d{1,2}:\d{2})(?::\d{2})?\s*(AM|PM)?/i);
      for (const match of records) {
        const description = clean(match[1]);
        const normalized = description.toLowerCase();
        let type = "other";
        if (/absence|absent/.test(normalized)) type = "absence";
        else if (/tardy/.test(normalized)) type = "tardy";
        else if (/early dismissal/.test(normalized)) type = "early_dismissal";
        else if (/present/.test(normalized)) type = "present";
        const arrivalTime = arrival ? arrival[1] + (arrival[2] ? " " + arrival[2].toUpperCase() : "") : "";
        const key = date + "|" + type + "|" + description.toLowerCase();
        const item = { date, code: type === "absence" ? "A" : type === "tardy" ? "T" : "", type, description, course: "", ...(arrivalTime ? { arrival_time: arrivalTime } : {}) };
        const previous = result.get(key);
        if (!previous || (!previous.arrival_time && item.arrival_time)) result.set(key, item);
      }
    }
    return [...result.values()].sort((a,b)=>a.date.localeCompare(b.date));
  }
  for (const row of root.querySelectorAll("tr")) {
    const cells = row.querySelectorAll("th,td");
    if (!cells.length) continue;
    const text = clean(row.text);
    const date = text.match(/\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2}/)?.[0] ?? "";
    if (!date) continue;
    const iso = isoDate(date) ?? date;
    const code = cells.map(cell => clean(cell.text)).find(value => /^(A|T|P|UA|EX|E|U|L)$/i.test(value)) ?? "";
    const combined = (code + " " + text).toLowerCase();
    const type = /tard|late/.test(combined) ? "tardy" : /absen|unexcused|excused/.test(combined) ? "absence" : /early dismiss/.test(combined) ? "early_dismissal" : /present/.test(combined) ? "present" : "other";
    const description = text || code || "Attendance record";
    result.set(iso + "|" + type + "|" + description.toLowerCase(), {date:iso,code,type,description,course:""});
  }
  return [...result.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export function parseAttendanceMonth(html: string) {
  const root = parse(html), calendar = root.querySelector("#plnMain_cldAttendance");
  if (!calendar) return { month: null as string | null, events: [] as any[], previous: null as { target: string; argument: string } | null };
  const header = calendar.querySelector(".sg-asp-calendar-header")?.text ?? "";
  // HAC can omit the header class on the legacy calendar; the month is still present in its text.
  const monthText = header || clean(calendar.text);
  const month = monthText.match(/([A-Za-z]+\s+\d{4})/)?.[1] ?? null;
  if (!month) return { month, events: [], previous: null };
  const monthDate = new Date(month + " 1"), year = monthDate.getFullYear(), monthIndex = monthDate.getMonth();
  const events: any[] = [];
  for (const span of calendar.querySelectorAll("[aria-label]")) {
    const label = clean(span.getAttribute("aria-label"));
    if (!label || /previous month|next month|school closed/i.test(label)) continue;
    const day = Number(label.match(/^(\d{1,2})\s*,/)?.[1]);
    if (!day || day > 31) continue;
    const date = year + "-" + String(monthIndex + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const style = span.parentNode?.getAttribute?.("style") ?? "";
    const background = style.match(/background(?:-color)?\s*:\s*([^;]+)/i)?.[1]?.trim() ?? null;
    const pairPattern = /period:\s*(\d+)\s*,\s*Attendance:\s*([^,]+?)(?:\s*,\s*Arrive Time:\s*([^,]+))?(?=,\s*period:|$)/gi;
    let match: RegExpExecArray | null, foundPair = false;
    while ((match = pairPattern.exec(label)) !== null) {
      foundPair = true;
      const attendanceType = clean(match[2]), rawArrivalTime = clean(match[3]) || null;
      const arrivalTime = rawArrivalTime ? rawArrivalTime.replace(/(:\d{2}):\d{2}(\s*[AP]M)$/i, "$1$2") : null;
      const type = /tardy/i.test(attendanceType) ? "tardy" : /absence/i.test(attendanceType) ? "absence" : /dismiss/i.test(attendanceType) ? "early_dismissal" : /suspension/i.test(attendanceType) ? "suspension" : "other";
      events.push({ date, period: Number(match[1]), attendance_type: attendanceType, type, arrival_time: arrivalTime, background_color: background, raw_label: label, code: "", description: attendanceType, course: "" });
    }
    if (!foundPair && /Attendance:/i.test(label)) {
      const attendanceType = clean(label.match(/Attendance:\s*(.+?)(?:,\s*Arrive Time:|$)/i)?.[1]), arrivalTime = clean(label.match(/Arrive Time:\s*(.+)$/i)?.[1]) || null;
      if (attendanceType) events.push({ date, period: null, attendance_type: attendanceType, type: /tardy/i.test(attendanceType) ? "tardy" : /absence/i.test(attendanceType) ? "absence" : "other", arrival_time: arrivalTime, background_color: background, raw_label: label, code: "", description: attendanceType, course: "" });
    }
  }
  const prev = calendar.querySelector(".sg-asp-calendar-header a[href*='__doPostBack']")?.getAttribute("href") ?? "";
  const postback = prev.match(/__doPostBack\(['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\)/);
  return { month, events, previous: postback ? { target: postback[1], argument: postback[2] } : null };
}

async function fetchAttendanceHistory(s: HacSession) {
  const shell = await s.fetch("https://" + HOST + "/HomeAccess/Attendance/MonthView");
  if (shell.status !== 200 || /\/Account\/LogOn/i.test(new URL(shell.url).pathname)) throw new HacError("UPSTREAM_ERROR", "HAC attendance calendar could not be loaded.");
  const shellRoot = parse(shell.html), src = shellRoot.querySelector("iframe[src*='MonthlyView.aspx'], iframe[src*='MonthlyView'], iframe[src*='Attendance']")?.getAttribute("src");
  // Some HAC layouts render the calendar directly in the shell instead of the legacy iframe.
  if (!src) return parseAttendance(shell.html);
  let page = await s.fetch(new URL(src, shell.url).toString());
  const collected = new Map<string, any>(), visited = new Set<string>();
  for (let monthCount = 0; monthCount < 60; monthCount++) {
    if (page.status !== 200 || /\/Account\/LogOn/i.test(new URL(page.url).pathname)) break;
    const parsed = parseAttendanceMonth(page.html);
    if (!parsed.month || visited.has(parsed.month)) break;
    visited.add(parsed.month);
    for (const event of parsed.events) collected.set([event.date, event.period ?? "", event.attendance_type, event.arrival_time ?? ""].join("|"), event);
    if (!parsed.previous) break;
    const doc = parse(page.html), form = doc.querySelector("form");
    if (!form) break;
    const fields = new URLSearchParams();
    for (const input of form.querySelectorAll("input[name]")) {
      const name = input.getAttribute("name");
      if (!name || ["submit", "button", "image", "file"].includes((input.getAttribute("type") ?? "").toLowerCase())) continue;
      fields.append(name, input.getAttribute("value") ?? "");
    }
    fields.set("__EVENTTARGET", parsed.previous.target);
    fields.set("__EVENTARGUMENT", parsed.previous.argument);
    const action = form.getAttribute("action") ?? page.url;
    page = await s.fetch(new URL(action, page.url).toString(), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Referer: page.url, Origin: "https://" + HOST }, body: fields.toString() });
  }
  // HAC repeats an absence once for every missed class period. Show one absence per date/type and retain the affected periods.
  const normalized = new Map<string, any>();
  for (const event of collected.values()) {
    const isAbsence = event.type === "absence";
    const isDayLevelActivity = /school activity on campus/i.test(event.attendance_type);
    const key = isAbsence || isDayLevelActivity
      ? [event.date, event.attendance_type].join("|")
      : [event.date, event.period ?? "", event.attendance_type, event.arrival_time ?? ""].join("|");
    const existing = normalized.get(key);
    if (existing && (isAbsence || isDayLevelActivity)) {
      if (isAbsence) {
        const periods = new Set<number>(existing.periods ?? (existing.period == null ? [] : [existing.period]));
        if (event.period != null) periods.add(event.period);
        existing.periods = [...periods].sort((a, b) => a - b);
        existing.period = null;
      }
    } else {
      normalized.set(key, {
        ...event,
        ...(isAbsence && event.period != null ? { periods: [event.period], period: null } : {}),
        
      });
    }
  }
  return [...normalized.values()].sort((a, b) => a.date.localeCompare(b.date) || (a.period ?? 0) - (b.period ?? 0));
}

export async function fetchGrades(s: HacSession, recentLimit = 500) {
  const gradesPage = await s.fetch(COURSE_GRADES);
  if (/\/Account\/LogOn/i.test(new URL(gradesPage.url).pathname)) {
    throw new HacError("SESSION_EXPIRED", "HAC session was not accepted.");
  }
  if (gradesPage.status !== 200) throw new HacError("UPSTREAM_ERROR", `Grades page returned HTTP ${gradesPage.status}.`);
  // Assignments.aspx is the legacy Classwork iframe. Its HTML contains the
  // actual course tables; /Classes/Classwork is only the outer shell.
  const root = parse(gradesPage.html);
  const page = await s.fetch(GRADES);
  if (/\/Account\/LogOn/i.test(new URL(page.url).pathname)) throw new HacError("SESSION_EXPIRED", "HAC session expired before Classwork loaded.");
  if (page.status !== 200) throw new HacError("UPSTREAM_ERROR", `Classwork page returned HTTP ${page.status}.`);

  const shellRoot = parse(page.html);
  const warnings: string[] = [];
  let demographics = { available: false, studentId: "", name: "", birthDate: "", houseTeam: "", counselor: "", building: "", gender: "", calendar: "", grade: "", language: "", volunteerHours: "", paidHours: "" };
  try {
    const demographicPage = await s.fetch(DEMOGRAPHIC);
    if (demographicPage.status === 200 && !new URL(demographicPage.url).pathname.includes("/Account/LogOn")) {
      const demographicRoot = parse(demographicPage.html);
      const frame = demographicRoot.querySelector("iframe[src]");
      let demographicHtml = demographicPage.html;
      if (frame) {
        const src = frame.getAttribute("src") ?? "";
        if (src) {
          const framePage = await s.fetch(new URL(src, demographicPage.url).toString());
          if (framePage.status === 200) demographicHtml = framePage.html;
        }
      }
      demographics = parseDemographics(demographicHtml);
      if (!demographics.available) warnings.push("DEMOGRAPHIC_PROFILE_NOT_FOUND");
    } else warnings.push("DEMOGRAPHIC_UNAVAILABLE");
  } catch { warnings.push("DEMOGRAPHIC_UNAVAILABLE"); }


  let transcript = {
    weighted: { value: null as string | null, rank: null as string | null },
    unweighted: { value: null as string | null, rank: null as string | null },
    years: [] as any[],
    source: "HAC official transcript",
    gpaScope: "HAC cumulative GPA from completed transcript coursework; current in-progress semester excluded",
  };
  try {
    const transcriptShell = await s.fetch("https://" + HOST + "/HomeAccess/Grades/Transcript");
    if (transcriptShell.status !== 200 || /\/Account\/LogOn/i.test(new URL(transcriptShell.url).pathname)) throw new Error("Transcript shell unavailable");
    const transcriptRoot = parse(transcriptShell.html);
    const transcriptSrc = transcriptRoot.querySelector("iframe[src*='Transcript.aspx']")?.getAttribute("src");
    const transcriptPage = transcriptSrc ? await s.fetch(new URL(transcriptSrc, transcriptShell.url).toString()) : transcriptShell;
    if (transcriptPage.status !== 200 || /\/Account\/LogOn/i.test(new URL(transcriptPage.url).pathname)) throw new Error("Transcript content unavailable");
    transcript = parseTranscript(transcriptPage.html);
    if (!transcript.weighted.value && !transcript.unweighted.value) warnings.push("TRANSCRIPT_GPA_NOT_FOUND");
    if (!transcript.years.length) warnings.push("TRANSCRIPT_COURSE_HISTORY_NOT_FOUND");
  } catch { warnings.push("TRANSCRIPT_UNAVAILABLE"); }

  let attendance: any[] = [];
  try {
    attendance = await fetchAttendanceHistory(s);
    if (!attendance.length) warnings.push("ATTENDANCE_RECORDS_NOT_FOUND");
  } catch { warnings.push("ATTENDANCE_UNAVAILABLE"); }

  const coursesByName = new Map<string, { name: string; average: Measure; assignments: Assignment[]; weights: Record<string, number>; categorySummary: Record<string, { average: Measure; weight: Measure; studentPoints: Measure; maximumPoints: Measure; categoryPoints: Measure }> }>();
  const courseKey = (name: string) => clean(name).match(/^(\d{5,})/)?.[1] ?? clean(name).toLowerCase();
  for (const div of root.querySelectorAll("div.AssignmentClass, div.assignmentClass, div.assignment-class, [id*=AssignmentClass]")) {
    const name = clean(div.querySelector("a.sg-header-heading")?.text ?? div.querySelector(".sg-header-heading")?.text);
    if (!name) continue;
    const average = measure(div.querySelector("span[id*='lblOverallAverage']")?.text ?? "");
    coursesByName.set(courseKey(name), { name, average, assignments: [], weights: {}, categorySummary: {} });
  }
  console.info("[HACplus assignments] existing course grades", { courses: coursesByName.size, names: [...coursesByName.values()].map(c => c.name) });
  let activeCourse = "";
  const normalize = (v: string) => clean(v).toLowerCase().replace(/\s+/g, " ").replace(/[:*]/g, "");
  const courseHeading = (text: string) => {
    const t = clean(text);
    const m = t.match(/^(\d{5,}\s*-\s*\d+\s+.+?)(?:\s*\(Last Updated:.*)?$/i);
    return m?.[1] ?? "";
  };
  const headerRow = (cells: HTMLElement[]) => {
    const h = cells.map(c => normalize(c.text));
    return h.some(x => /date due|due date/.test(x)) &&
      h.some(x => x === "assignment" || x.includes("assignment")) &&
      h.some(x => x === "score" || x.includes("score"));
  };
  const columns = (headers: string[], ...aliases: string[]) => headers.findIndex(h => aliases.some(a => h === a || h.includes(a)));
  const allElements = root.querySelectorAll("*");
  const tables = root.querySelectorAll("table");
  const rows = root.querySelectorAll("tr");
  console.info("[HACplus assignments] classwork page", {
    status: gradesPage.status, finalPath: new URL(gradesPage.url).pathname, htmlLength: gradesPage.html.length,
    iframeTables: tables.length, iframeRows: rows.length,
    shellStatus: page.status, shellPath: new URL(page.url).pathname, shellTables: shellRoot.querySelectorAll("table").length,
    links: root.querySelectorAll("a").length,
  });

  // The legacy iframe uses course heading elements followed by one or more
  // nested tables. Walk the actual document order so every assignment table
  // inherits the nearest preceding course heading. Never create a catch-all
  // "Unassigned course" bucket: unidentified rows are excluded and diagnosed.
  let elementIndex = 0;
  for (const table of tables) {
    // Ignore layout tables that wrap the real assignment tables; parsing both
    // would duplicate every nested assignment row.
    if (table.querySelector("table")) continue;
    const tableIndex = allElements.indexOf(table);
    for (; elementIndex < tableIndex; elementIndex++) {
      const el = allElements[elementIndex];
      const text = clean(el.text);
      const heading = text.length <= 180 && !el.querySelector("table") ? courseHeading(text) : "";
      if (heading) {
        activeCourse = heading;
        if (!coursesByName.has(courseKey(activeCourse))) {
          coursesByName.set(courseKey(activeCourse), { name: activeCourse, average: measure(""), assignments: [], weights: {}, categorySummary: {} });
        }
      }
    }
    if (!activeCourse) {
      console.warn("[HACplus assignments] skipped table without a recognized course heading", { tableIndex });
      continue;
    }
    const tableRows = table.querySelectorAll("tr");
    let activeHeaders: string[] = [];
    for (const row of tableRows) {
      const cells = row.querySelectorAll("th,td");
      if (!cells.length) continue;
      const rowHeaders = cells.map(cell => normalize(cell.text));
      // The HAC category table is the authoritative source for category
      // averages and weights, including unpublished assignments.
      if (rowHeaders.some(x => x === "category") && rowHeaders.some(x => x.includes("category weight"))) {
        const categoryIndex = rowHeaders.findIndex(x => x === "category");
        const pointsIndex = rowHeaders.findIndex(x => x.includes("student") && x.includes("points"));
        const maxIndex = rowHeaders.findIndex(x => x.includes("maximum points"));
        const percentIndex = rowHeaders.findIndex(x => x.includes("percent"));
        const weightIndex = rowHeaders.findIndex(x => x.includes("category weight"));
        const categoryPointsIndex = rowHeaders.findIndex(x => x.includes("category points"));
        const course = coursesByName.get(courseKey(activeCourse));
        for (const summaryRow of tableRows.slice(tableRows.indexOf(row) + 1)) {
          const summaryCells = summaryRow.querySelectorAll("th,td");
          if (!course || summaryCells.length <= Math.max(categoryIndex, weightIndex, percentIndex)) continue;
          const label = clean(summaryCells[categoryIndex]?.text);
          const key = normalize(label);
          const kind = (key === "fa" || key.startsWith("formative")) ? "formative"
            : (key === "sa" || key.startsWith("summative")) ? "summative" : "";
          if (!kind) continue;
          const summary = {
            average: measure(percentIndex >= 0 ? summaryCells[percentIndex]?.text ?? "" : ""),
            weight: measure(summaryCells[weightIndex]?.text ?? ""),
            studentPoints: measure(pointsIndex >= 0 ? summaryCells[pointsIndex]?.text ?? "" : ""),
            maximumPoints: measure(maxIndex >= 0 ? summaryCells[maxIndex]?.text ?? "" : ""),
            categoryPoints: measure(categoryPointsIndex >= 0 ? summaryCells[categoryPointsIndex]?.text ?? "" : ""),
          };
          course.categorySummary[kind] = summary;
          if (summary.weight.value !== null) course.weights[kind] = summary.weight.value;
        }
        activeHeaders = [];
        continue;
      }
      if (headerRow(cells)) {
        activeHeaders = rowHeaders;
        console.info("[HACplus assignments] classwork table", { course: activeCourse, headers: activeHeaders });
        continue;
      }
      if (!activeHeaders.length || cells.length < activeHeaders.length) continue;
      const cell = (aliases: string[]) => {
        const i = columns(activeHeaders, ...aliases);
        return i >= 0 ? clean(cells[i]?.text) : "";
      };
      const nameIndex = columns(activeHeaders, "assignment", "assignment name", "activity", "title");
      if (nameIndex < 0) continue;
      const nameCell = cells[nameIndex];
      const name = clean(nameCell?.querySelector("a")?.text ?? nameCell?.text);
      if (!name || /^(assignment|total|average)$/i.test(name)) continue;
      const due = cell(["date due", "due date"]);
      const assigned = cell(["date assigned", "assigned date"]);
      const course = coursesByName.get(courseKey(activeCourse));
      if (!course) continue;
      course.assignments.push({
        name,
        category: cell(["category"]),
        dateDue: { raw: due, iso: isoDate(due) },
        dateAssigned: { raw: assigned, iso: isoDate(assigned) },
        score: measure(cell(["score"])),
        totalPoints: measure(cell(["total points", "points possible"])),
        percentage: measure(cell(["percentage", "percent"])),
        weightedScore: measure(cell(["weighted score"])),
        weightedTotalPoints: measure(cell(["weighted total points"])),
        weight: measure(cell(["weight"])),
      });
    }
  }
  const unassignedTables = tables.length - tables.filter(table => {
    const index = allElements.indexOf(table);
    return allElements.slice(0, index).some(el => courseHeading(clean(el.text)) && !el.querySelector("table"));
  }).length;
  if (unassignedTables) warnings.push("SOME_CLASSWORK_TABLES_HAD_NO_RECOGNIZED_COURSE_HEADING");
  console.info("[HACplus assignments] parsed course groups", [...coursesByName.values()].map(c => ({ course: c.name, assignmentsFound: c.assignments.length })));

  const courses: Course[] = [...coursesByName.values()].map(course => {
    const sorted = course.assignments
      .map((a, i) => ({ a, i }))
      .sort((x, y) => (y.a.dateDue.iso ?? "").localeCompare(x.a.dateDue.iso ?? "") || x.i - y.i)
      .map(x => x.a);
    console.info("[HACplus assignments] parsed classwork course", {
      course: course.name, assignmentsFound: sorted.length
    });
    return {
      name: course.name,
      average: course.average,
      assignmentCount: sorted.length,
      assignments: sorted.slice(0, Math.max(1, recentLimit)),
      weights: course.weights,
      categorySummary: course.categorySummary,
      gradeBreakdown: calculateGradeBreakdown(sorted, course.average, course.weights),
    };
  });

  if (courses.length === 0) warnings.push("NO_COURSES_FOUND");
  const totalAssignments = courses.reduce((n, c) => n + c.assignmentCount, 0);
  if (totalAssignments === 0) warnings.push("NO_ASSIGNMENTS_FOUND_ON_CLASSWORK");
  console.info("[HACplus assignments] classwork parse summary", {
    courses: courses.length, totalAssignments, warnings
  });
  const shellText = clean(shellRoot.text);
  const studentName = shellText.match(/Skip to main content\\s+(.+?)\\s+My Account/i)?.[1] ?? "";
  return { courses, warnings, transcript, attendance, demographics, ...(studentName ? { student_name: studentName } : {}) };
}
