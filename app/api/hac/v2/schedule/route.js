import { load } from "cheerio";
import getRequestSession from "../helpers/getsession";
import { readCredentials, rejectLegacyQueryAuth, json } from "../helpers/auth";
import demoAcc from "./demoAcc";

// Credentials are read per-request, so this can never be prerendered.
export const dynamic = "force-dynamic";

async function handler(request) {
  const { username, password, source } = await readCredentials(request);

  const rejected = rejectLegacyQueryAuth(source);
  if (rejected) return rejected;

  if (!username || !password) {
    return json({ error: "Missing username or password" }, 400, source);
  }

  if (username == "demo" && password == "demo") {
    return json(demoAcc, 200, source);
  }

  try {
    // Get the session using the helper function
    const session = await getRequestSession(username, password);

    if (session == "pass error") {
      return json({ error: "Incorrect username or password" }, 400, source);
    }

    // Fetch the transcript page
    const response = await session.get(
      "https://hac.friscoisd.org/HomeAccess/Content/Student/Classes.aspx"
    );

    // Parse the transcript page content
    const $ = load(response.data);

    const schedule = [];

    // Find and process courses
    $("tr.sg-asp-table-data-row").each((i, row) => {
      const tds = $(row)
        .find("td")
        .map((_, td) => $(td).text().trim())
        .get();

      if (tds.length > 3) {
        schedule.push({
          building: tds[7],
          courseCode: tds[0],
          courseName: tds[1],
          days: tds[5],
          markingPeriods: tds[6],
          periods: tds[2],
          room: tds[4],
          status: tds[8],
          teacher: tds[3],
        });
      }
    });

    // Return the response
    return json({ schedule }, 200, source);
  } catch (error) {
    console.error("Failed to fetch schedule data:", error);
    return json({ error: "Failed to fetch schedule data" }, 500, source);
  }
}

export const GET = handler;
export const POST = handler;
