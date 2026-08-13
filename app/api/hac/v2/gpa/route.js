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
    const transcriptPageResponse = await session.get(
      "https://hac.friscoisd.org/HomeAccess/Content/Student/Transcript.aspx"
    );

    // Parse the transcript page content
    const $ = load(transcriptPageResponse.data);

    // Extract GPA and rank
    const weightedGpa = $("#plnMain_rpTranscriptGroup_lblGPACum1").text();
    const unweightedGpa = $("#plnMain_rpTranscriptGroup_lblGPACum2").text();
    let rank = null;

    try {
      rank = $("#plnMain_rpTranscriptGroup_lblGPARank1").text();
    } catch (err) {
      console.error("Rank not found:", err);
    }

    return json(
      {
        weightedGPA: weightedGpa,
        unweightedGPA: unweightedGpa,
        rank: rank || "N/A",
      },
      200,
      source
    );
  } catch (error) {
    console.error("Failed to fetch transcript data:", error);
    return json({ error: "Failed to fetch transcript data" }, 500, source);
  }
}

export const GET = handler;
export const POST = handler;
