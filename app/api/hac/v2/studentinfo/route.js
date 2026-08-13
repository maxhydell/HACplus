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

    // Fetch the registration page
    const registrationPageResponse = await session.get(
      "https://hac.friscoisd.org/HomeAccess/Content/Student/Registration.aspx"
    );

    // Parse the registration page content
    const $ = load(registrationPageResponse.data);

    const studentName = $("#plnMain_lblRegStudentName").text();
    const studentBirthdate = $("#plnMain_lblBirthDate").text();
    const studentCounselor = $("#plnMain_lblCounselor").text();
    const studentCampus = $("#plnMain_lblBuildingName").text();
    const studentGrade = $("#plnMain_lblGrade").text();

    // Try to get the student id
    let studentId = $("#plnMain_lblRegStudentID").text();

    if (!studentId) {
      // If studentId is not found, fetch the schedule page
      const schedulePageResponse = await session.get(
        "https://hac.friscoisd.org/HomeAccess/Content/Student/Classes.aspx"
      );
      const $schedule = load(schedulePageResponse.data);
      studentId = $schedule("#plnMain_lblRegStudentID").text();
    }

    return json(
      {
        id: studentId,
        name: studentName,
        birthdate: studentBirthdate,
        campus: studentCampus,
        grade: studentGrade,
        counselor: studentCounselor,
      },
      200,
      source
    );
  } catch (error) {
    console.error("Failed to fetch student info:", error);
    return json({ error: "Failed to fetch student info" }, 500, source);
  }
}

export const GET = handler;
export const POST = handler;
