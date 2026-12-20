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
  weight?: Measure;
};
export type Course = {
  name: string;
  average: Measure;
  assignmentCount: number;
  assignments: Assignment[];
  weights?: Record<string, number>;
};



// Transcript GPA reflects completed semesters; the current semester is not included.
function parseTranscriptGpa(html: string) {
  const root = parse(html);
  const rows = root.querySelectorAll("tr");
  const findRow = (label: RegExp) => {
    for (const row of rows) {
      const cells = row.querySelectorAll("th,td").map(cell => clean(cell.text));
      const text = clean(row.text);
      if (!label.test(text)) continue;
      const gpa = cells.find(cell => /^\d+\.\d{1,4}$/.test(cell));
      const rank = cells.find(cell => /^\d+\s*\/\s*\d+$/.test(cell));
      const fallback = text.match(/(\d+\.\d{1,4})\s+(\d+\s*\/\s*\d+)/);
      return { value: gpa ?? fallback?.[1] ?? null, rank: rank ?? fallback?.[2]?.replace(/\s+/g, " ") ?? null };
    }
    return { value: null, rank: null };
  };
  return { weighted: findRow(/weighted\s+gpa/i), unweighted: findRow(/unweighted\s+gpa/i) };
}

function parseDemographics(html: string) {
  const root = parse(html);
  const rows = root.querySelectorAll("tr");
  const values = new Map<string, string>();
  const normalize = (s: string) => clean(s).replace(/\\s*:\\s*$/, "").toLowerCase();
  for (const row of rows) {
    const cells = row.querySelectorAll("th,td").map(cell => clean(cell.text));
    if (cells.length >= 2) {
      for (let i = 0; i < cells.length - 1; i++) {
        const key = normalize(cells[i]);
        if (key && cells[i + 1]) values.set(key, cells[i + 1]);
      }
    }
  }
  const text = clean(root.text);
  const pick = (...labels: string[]) => {
    for (const label of labels) {
      const direct = values.get(label.toLowerCase());
      if (direct) return direct;
      const escaped = label.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&");
      const match = text.match(new RegExp("(?:^|\\\\s)" + escaped + "\\\\s*:\\\\s*(.+?)(?=\\\\s+[A-Z][A-Za-z /&()-]{2,32}\\\\s*:|$)", "i"));
      if (match?.[1]) return clean(match[1]);
    }
    return "";
  };
  const studentId = pick("Student ID", "Student Number");
  const rawName = pick("Student Name", "Name");
  const birthDate = pick("Birth Date", "Date of Birth");
  return {
    available: !!(studentId || rawName || birthDate),
    studentId,
    name: rawName ? rawName.replace(/^([^,]+),\\s*(.+)$/, "$2 $1") : "",
    birthDate,
    houseTeam: pick("House/Team", "House / Team"),
    counselor: pick("Counselor"),
    building: pick("Building", "School"),
    gender: pick("Gender"),
    calendar: pick("Calendar"),
    grade: pick("Grade"),
    language: pick("Language"),
    volunteerHours: pick("Comm Service Hours - Volunteer", "Community Service Hours - Volunteer"),
    paidHours: pick("Comm Service Hours - Paid", "Community Service Hours - Paid"),
  };
}

function parseAttendance(html: string) {
  const root = parse(html);
  const found: Array<{ date: string; code: string; type: string; description: string; course: string }> = [];
  const add = (rawDate: string, rawCode: string, rawText: string, rawCourse = "") => {
    const date = isoDate(rawDate) ?? (/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null);
    if (!date) return;
    const text = clean(rawText), code = clean(rawCode).slice(0, 16);
    const combined = (code + " " + text).toLowerCase();
    let type = "other";
    if (/absen|unexcused|excused|\babs\b/.test(combined) || /^a$/i.test(code)) type = "absence";
    else if (/tard|late|late arrival/.test(combined) || /^t$/i.test(code)) type = "tardy";
    else if (/early dismiss|early release/.test(combined)) type = "early_dismissal";
    else if (/present|in attendance/.test(combined) || /^p$/i.test(code)) type = "present";
    if (type === "other" && !code && !text) return;
    found.push({ date, code, type, description: text || code || "Attendance record", course: clean(rawCourse) });
  };
  for (const row of root.querySelectorAll("tr")) {
    const cells = row.querySelectorAll("th,td");
    if (!cells.length) continue;
    const text = clean(row.text);
    const date = text.match(/\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2}/)?.[0] ?? "";
    if (!date) continue;
    const code = cells.map(cell => clean(cell.text)).find(value => /^(A|T|P|UA|EX|E|U|L)$/i.test(value)) ?? "";
    add(date, code, text);
  }
  for (const node of root.querySelectorAll(".fc-event, .attendance-event, [data-attendance-code], [data-attendance-date]")) {
    const date = node.getAttribute("data-date") ?? node.getAttribute("data-attendance-date") ?? node.getAttribute("title") ?? "";
    const code = node.getAttribute("data-attendance-code") ?? node.getAttribute("data-code") ?? "";
    add(date, code, node.text);
  }
  const unique = new Map<string, typeof found[number]>();
  for (const item of found) unique.set([item.date, item.code, item.type, item.description].join("|"), item);
  return [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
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
  let demographics = { available: false, studentId: "", name: "", birthDate: "", houseTeam: "", counselor: "", building: "", gender: "", calendar: "", grade: "", language: "", volunteerHours: "", paidHours: "" };
  try {
    const demographicPage = await s.fetch(DEMOGRAPHIC);
    if (demographicPage.status === 200 && !/\\/Account\\/LogOn/i.test(new URL(demographicPage.url).pathname)) {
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

  const warnings: string[] = [];

  let transcript = { weighted: { value: null as string | null, rank: null as string | null }, unweighted: { value: null as string | null, rank: null as string | null } };
  try {
    const transcriptPage = await s.fetch(`https://${HOST}/HomeAccess/Grades/Transcript`);
    if (transcriptPage.status === 200 && !/\/Account\/LogOn/i.test(new URL(transcriptPage.url).pathname)) {
      transcript = parseTranscriptGpa(transcriptPage.html);
      if (!transcript.weighted.value && !transcript.unweighted.value) warnings.push("TRANSCRIPT_GPA_NOT_FOUND");
    } else warnings.push("TRANSCRIPT_UNAVAILABLE");
  } catch { warnings.push("TRANSCRIPT_UNAVAILABLE"); }

  let attendance: Array<{ date: string; code: string; type: string; description: string; course: string }> = [];
  try {
    const links = [...shellRoot.querySelectorAll("a"), ...root.querySelectorAll("a")];
    const attendanceHref = links.map(a => a.getAttribute("href") ?? "").find(href => /attendance/i.test(href) && !/^javascript:/i.test(href));
    const candidates = [
      ...(attendanceHref ? [new URL(attendanceHref, page.url).toString()] : []),
      `https://${HOST}/HomeAccess/Attendance/Attendance`,
      `https://${HOST}/HomeAccess/Attendance/MonthView`,
      `https://${HOST}/HomeAccess/Home/WeekView`,
    ];
    for (const candidate of [...new Set(candidates)]) {
      try {
        const attendancePage = await s.fetch(candidate);
        if (attendancePage.status !== 200 || /\/Account\/LogOn/i.test(new URL(attendancePage.url).pathname)) continue;
        const parsed = parseAttendance(attendancePage.html);
        if (parsed.length) { attendance = parsed; break; }
      } catch { /* Try the next district-compatible attendance route. */ }
    }
    if (!attendance.length) warnings.push("ATTENDANCE_RECORDS_NOT_FOUND");
  } catch { warnings.push("ATTENDANCE_UNAVAILABLE"); }

  const coursesByName = new Map<string, { name: string; average: Measure; assignments: Assignment[]; weights: Record<string, number> }>();
  const courseKey = (name: string) => clean(name).match(/^(\d{5,})/)?.[1] ?? clean(name).toLowerCase();
  for (const div of root.querySelectorAll("div.AssignmentClass, div.assignmentClass, div.assignment-class, [id*=AssignmentClass]")) {
    const name = clean(div.querySelector("a.sg-header-heading")?.text ?? div.querySelector(".sg-header-heading")?.text);
    if (!name) continue;
    const average = measure(div.querySelector("span[id*='lblOverallAverage']")?.text ?? "");
    coursesByName.set(courseKey(name), { name, average, assignments: [], weights: {} });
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
          coursesByName.set(courseKey(activeCourse), { name: activeCourse, average: measure(""), assignments: [], weights: {} });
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
      if (headerRow(cells)) {
        activeHeaders = cells.map(cell => normalize(cell.text));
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
