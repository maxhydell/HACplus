import { HacSession, signIn } from "./hac.ts";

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
