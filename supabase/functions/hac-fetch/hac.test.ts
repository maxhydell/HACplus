import { HacSession, signIn, parseAttendanceMonth, parseDemographics } from "./hac.ts";

const LOGIN_HTML = `<!doctype html>
<html><body>
<form action="/HomeAccess/Account/LogOn?ReturnUrl=%2fHomeAccess%2fHome%2fWeekView" method="post">
  <input type="hidden" name="__RequestVerificationToken" value="fixture-token">
  <input type="hidden" name="Type" value="Normal">
  <input type="hidden" name="LocalLogin" value="False">
  <input type="hidden" name="SiteCode" value="">
  <input type="hidden" name="SCKTY00328510CustomEnabled" value="False">
  <input type="hidden" name="SCKTY00436568CustomEnabled" value="False">
  <input type="hidden" name="Database" value="10">
  <input type="hidden" name="VerificationOption" value="UsernamePassword">
  <input type="text" name="LogOnDetails.UserName" value="">
  <input class="hidden" type="text" name="tempUN" value="">
  <input class="hidden" type="password" name="tempPW" value="">
  <input type="password" name="LogOnDetails.Password" value="">
  <button type="submit" id="login" name="login" value="">Sign In</button>
</form></body></html>`;

Deno.test("St. Johns HAC login submits the real fields, preserves hidden fields, and ignores decoys", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; method: string; body: string; cookie: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    requests.push({
      url,
      method,
      body: typeof init?.body === "string" ? init.body : "",
      cookie: new Headers(init?.headers).get("Cookie") ?? "",
    });

    if (method === "GET" && url.includes("/Account/LogOn")) {
      return new Response(LOGIN_HTML, {
        status: 200,
        headers: { "Set-Cookie": "HACSESSION=fixture-session; Path=/; HttpOnly" },
      });
    }
    if (method === "POST" && url.includes("/Account/LogOn")) {
      return new Response(null, {
        status: 302,
        headers: { Location: "/HomeAccess/Home/WeekView" },
      });
    }
    if (method === "GET" && url.includes("/Home/WeekView")) {
      return new Response("<html><body><h1>Authenticated home</h1></body></html>", { status: 200 });
    }
    throw new Error("Unexpected fixture request");
  }) as typeof fetch;

  try {
    await signIn(new HacSession(), "fixture-user", "fixture-password");
  } finally {
    globalThis.fetch = originalFetch;
  }

  const post = requests.find((r) => r.method === "POST");
  if (!post) throw new Error("Expected one login POST");
  const fields = new URLSearchParams(post.body);

  if (fields.get("LogOnDetails.UserName") !== "fixture-user") throw new Error("Real username field was not populated");
  if (fields.get("LogOnDetails.Password") !== "fixture-password") throw new Error("Real password field was not populated");
  if (fields.get("tempUN") !== "" || fields.get("tempPW") !== "") throw new Error("Decoy fields must be submitted empty, never populated with credentials");
  if (fields.get("__RequestVerificationToken") !== "fixture-token") throw new Error("Anti-forgery token was not preserved");
  if (fields.get("Database") !== "10" || fields.get("VerificationOption") !== "UsernamePassword") {
    throw new Error("District login settings were not preserved");
  }
  if (!post.cookie.includes("HACSESSION=fixture-session")) throw new Error("Initial HAC session cookie was not preserved");
  if (requests.filter((r) => r.method === "POST").length !== 1) throw new Error("Login must not be retried");
});


Deno.test("attendance parser reads HAC month text and groups period activity by date", () => {
  const html = `<table id="plnMain_cldAttendance">
    <tr><td>November 2026</td></tr>
    <tr><td><span aria-label="13, period: 2, Attendance: School Activity on Campus, period: 3, Attendance: School Activity on Campus, period: 4, Attendance: School Activity on Campus">13</span></td></tr>
  </table>`;
  const parsed = parseAttendanceMonth(html);
  if (parsed.month !== "November 2026") throw new Error("Calendar month was not detected");
  if (parsed.events.length !== 1) throw new Error("Same-day school activity should be grouped into one record");
  if (parsed.events[0].date !== "2026-11-13") throw new Error("Attendance date was not parsed");
  if (parsed.events[0].attendance_type !== "School Activity on Campus") throw new Error("Attendance label was not preserved");
});

Deno.test("attendance parser accepts HAC aria-labels on non-span calendar elements", () => {
  const html = `<table id="plnMain_cldAttendance">
    <tr><td class="sg-asp-calendar-header">December 2026</td></tr>
    <tr><td aria-label="21, period: 1, Attendance: Unexcused Absence">21</td></tr>
  </table>`;
  const parsed = parseAttendanceMonth(html);
  if (parsed.month !== "December 2026") throw new Error("Calendar month was not detected");
  if (parsed.events.length !== 1 || parsed.events[0].type !== "absence") throw new Error("Non-span attendance event was not parsed");
  if (parsed.events[0].date !== "2026-12-21") throw new Error("Attendance date was not parsed");
});

Deno.test("community service demographics retain only numeric volunteer and paid hours", () => {
  const html = `<html><body>
    <div>Student ID: S123 Student Name: Example Student Birth Date: 01/01/2009
    House/Team: Blue Counselor: Example Building: Academy Gender: X Calendar: A Grade: 10 Language: English
    Comm Service Hours - Volunteer: 110.45 Comm Service Hours - Paid: 0.00
    Lottery Results - Accepted: Lottery Results - Waitlisted: inline script function buttonContactEdit() { return false; }</div>
  </body></html>`;
  const demographics = parseDemographics(html);
  if (demographics.volunteerHours !== "110.45") throw new Error("Volunteer hours should be parsed as 110.45");
  if (demographics.paidHours !== "0.00") throw new Error("Paid hours should stop at 0.00 and exclude trailing page text");
});
