export async function GET() {
  return Response.json({
    info: "Welcome to GradeMate Backend API! This is what backs our web application and our mobile application.",
    status: "working",
    auth: {
      preferred: "Authorization: Basic base64(username:password)",
      alternative: "POST with a JSON body { username, password }",
      deprecated:
        "?username=...&password=... query parameters -- still accepted for " +
        "existing clients, but credentials in a URL leak into logs and " +
        "browser history. Migrate to one of the methods above.",
    },
  });
}
