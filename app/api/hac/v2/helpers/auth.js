// Shared credential handling for the v2 API.
//
// Credentials are accepted from three places, in order of preference:
//
//   1. `Authorization: Basic base64(username:password)`  -- preferred
//   2. A JSON POST body `{ "username": "...", "password": "..." }`
//   3. `?username=...&password=...` query params         -- DEPRECATED
//
// (3) is the original v2 contract and still works so that already-shipped
// mobile clients keep functioning, but it puts credentials in the request
// line, where they end up in server access logs, proxy/CDN logs, browser
// history and `Referer` headers. Responses served that way carry a
// `Deprecation` header.
//
// Once every client has migrated, set ALLOW_LEGACY_QUERY_AUTH=false to
// reject query-string credentials outright.

const LEGACY_QUERY_AUTH_ALLOWED =
  process.env.ALLOW_LEGACY_QUERY_AUTH !== "false";

/**
 * Pulls credentials and extra params off a request, regardless of method.
 *
 * @returns {Promise<{username: string|null, password: string|null,
 *                    source: "header"|"body"|"query"|null,
 *                    param: (name: string) => string|null}>}
 */
export async function readCredentials(request) {
  const { searchParams } = new URL(request.url);

  let body = {};
  if (request.method === "POST") {
    try {
      body = (await request.json()) ?? {};
    } catch {
      body = {};
    }
  }

  // Extra (non-credential) params such as `mp` may arrive either way.
  const param = (name) => body?.[name] ?? searchParams.get(name) ?? null;

  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(authHeader.slice(6), "base64").toString(
        "utf8"
      );
      const sep = decoded.indexOf(":");
      if (sep !== -1) {
        return {
          username: decoded.slice(0, sep),
          password: decoded.slice(sep + 1),
          source: "header",
          param,
        };
      }
    } catch {
      // Malformed header -- fall through to the other sources.
    }
  }

  if (body.username && body.password) {
    return {
      username: String(body.username),
      password: String(body.password),
      source: "body",
      param,
    };
  }

  const queryUser = searchParams.get("username");
  const queryPass = searchParams.get("password");
  if (queryUser && queryPass) {
    return {
      username: queryUser,
      password: queryPass,
      source: "query",
      param,
    };
  }

  return { username: null, password: null, source: null, param };
}

/**
 * Returns a 400 Response if credentials arrived by query string while the
 * legacy path is switched off, otherwise null.
 */
export function rejectLegacyQueryAuth(source) {
  if (source === "query" && !LEGACY_QUERY_AUTH_ALLOWED) {
    return json(
      {
        error:
          "Credentials in query parameters are no longer accepted. " +
          "Send them in an Authorization: Basic header or a JSON POST body.",
      },
      400
    );
  }
  return null;
}

/**
 * JSON Response helper. Adds deprecation headers when the caller
 * authenticated over the legacy query-string path.
 */
export function json(data, status = 200, source = null) {
  const headers = { "Content-Type": "application/json" };

  if (source === "query") {
    headers["Deprecation"] = "true";
    headers["Warning"] =
      '299 - "Credentials in query parameters are deprecated and will be ' +
      'removed. Use an Authorization: Basic header or a JSON POST body."';
  }

  // These responses are per-user data; never let a shared cache hold them.
  headers["Cache-Control"] = "no-store, private";

  return new Response(JSON.stringify(data), { status, headers });
}
