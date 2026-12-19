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
const GRADES = `https://${HOST}/HomeAccess/Content/Student/Assignments.aspx`;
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

export async function fetchGrades(s: HacSession, recentLimit = 20) {
  const page = await s.fetch(GRADES);
  if (/\/Account\/LogOn/i.test(new URL(page.url).pathname)) {
    throw new HacError("SESSION_EXPIRED", "HAC session was not accepted.");
  }
  if (page.status !== 200) throw new HacError("UPSTREAM_ERROR", `Grades page returned HTTP ${page.status}.`);

  const root = parse(page.html);
  const warnings: string[] = [];
  const candidateContainers = root.querySelectorAll("div.AssignmentClass, div.assignmentClass, div.assignment-class, [id*=AssignmentClass]");
  console.info("[HACplus assignments] grades page", { status: page.status, finalPath: new URL(page.url).pathname, htmlLength: page.html.length, candidateCourseContainers: candidateContainers.length, tables: root.querySelectorAll("table").length });
  if (candidateContainers.length === 0) {
    console.info("[HACplus assignments] page structure sample", root.querySelectorAll("div").filter(d => /assignment|course|class/i.test((d.getAttribute("class") ?? "") + " " + (d.getAttribute("id") ?? ""))).slice(0, 30).map(d => ({ tag: d.tagName, id: d.getAttribute("id") ?? "", className: d.getAttribute("class") ?? "", tables: d.querySelectorAll("table").length })));
  }
  const courses: Course[] = candidateContainers.map((div) => {
    const name = clean(div.querySelector("a.sg-header-heading")?.text ?? div.querySelector(".sg-header-heading")?.text);
    const average = measure(div.querySelector("span[id*='lblOverallAverage']")?.text ?? "");

    const all: Assignment[] = [];
    const weights: Record<string, number> = {};
    for (const table of div.querySelectorAll("table")) {
      const headerCells = table.querySelectorAll("th, thead td");
      const headers = headerCells.map((th) => clean(th.text).toLowerCase().replace(/\\s+/g, " ").replace(/[:*]/g, ""));
      const findCol = (...names: string[]) => headers.findIndex(h => names.includes(h));
      const nameIdx = findCol("assignment", "assignment name", "name", "activity", "title");
      if (headers.length) console.info("[HACplus assignments] table headers", { course: name, headers, dataRows: table.querySelectorAll("tr").filter(row => row.querySelectorAll("td").length > 0).length });
      const col = (h: string) => findCol(h);
      const categoryIdx = headers.findIndex(h => h === "category" || h.includes("category"));
      const weightIdx = headers.findIndex(h => h === "weight" || h.includes("weight"));
      if (nameIdx < 0) {
        // HAC's category summary table exposes the explicit weighting used by the course.
        if (categoryIdx >= 0 && weightIdx >= 0) {
          for (const row of table.querySelectorAll("tr").filter(row => row.querySelectorAll("td").length > 0)) {
            const tds = row.querySelectorAll("td");
            const category = clean(tds[categoryIdx]?.text);
            const rawWeight = measure(tds[weightIdx]?.text ?? "");
            if (category && rawWeight.kind === "numeric" && rawWeight.value !== null) {
              const normalized = rawWeight.value > 1 ? rawWeight.value / 100 : rawWeight.value;
              if (normalized >= 0 && normalized <= 1) weights[category] = normalized;
            }
          }
        }
        continue;
      }
      for (const row of table.querySelectorAll("tr").filter(row => row.querySelectorAll("td").length > 0)) {
        const tds = row.querySelectorAll("td");
        const cell = (i: number) => (i >= 0 && tds[i] ? clean(tds[i].text) : "");
        const nameCell = tds[nameIdx];
        const due = cell(findCol("date due", "due date", "due"));
        const assigned = cell(findCol("date assigned", "assigned date", "assigned"));
        all.push({
          name: clean(nameCell?.querySelector("a")?.text ?? nameCell?.text),
          category: cell(findCol("category", "assignment category")),
          dateDue: { raw: due, iso: isoDate(due) },
          dateAssigned: { raw: assigned, iso: isoDate(assigned) },
          score: measure(cell(findCol("score", "points earned", "earned"))),
          totalPoints: measure(cell(findCol("total points", "points possible", "possible"))),
          percentage: measure(cell(findCol("percentage", "percent", "%"))),
          weightedScore: measure(cell(findCol("weighted score", "weighted points"))),
          weight: measure(cell(col("weight"))),
        });
      }
    }
    // Newest due date first; undated rows last. Stable otherwise.
    const sorted = all
      .map((a, i) => ({ a, i }))
      .sort((x, y) => (y.a.dateDue.iso ?? "").localeCompare(x.a.dateDue.iso ?? "") || x.i - y.i)
      .map((x) => x.a);
    const weightTotal = Object.values(weights).reduce((sum, value) => sum + value, 0);
    const validWeights = Object.keys(weights).length > 0 && Math.abs(weightTotal - 1) <= 0.02;
    if (Object.keys(weights).length > 0 && !validWeights) warnings.push("INCOMPLETE_CATEGORY_WEIGHTS");
    console.info("[HACplus assignments] parsed course", { course: name, average: average.raw, assignmentsFound: all.length, tables: div.querySelectorAll("table").length });
    return {
      name, average, assignmentCount: all.length,
      assignments: sorted.slice(0, Math.max(1, recentLimit)),
      ...(validWeights ? { weights } : {}),
    };
  });

  if (courses.length === 0) warnings.push("NO_COURSES_FOUND");
  console.info("[HACplus assignments] parse summary", { courses: courses.length, totalAssignments: courses.reduce((n, c) => n + c.assignmentCount, 0), warnings });
  return { courses, warnings };
}
