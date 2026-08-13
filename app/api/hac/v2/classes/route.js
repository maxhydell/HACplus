import * as cheerio from "cheerio";
import getRequestSession from "../helpers/getsession";
import getCouseWeight from "../helpers/getCouseWeight";
import { readCredentials, rejectLegacyQueryAuth, json } from "../helpers/auth";
import demoAcc from "./demoAcc";

// Credentials are read per-request, so this can never be prerendered.
// Declaring it here also keeps `next build` from attempting static generation
// and logging a DYNAMIC_SERVER_USAGE stack trace.
export const dynamic = "force-dynamic";

async function handler(request) {
  const { username, password, source } = await readCredentials(request);

  const rejected = rejectLegacyQueryAuth(source);
  if (rejected) return rejected;

  try {
    if (!username || !password) {
      return json({ error: "Missing username or password" }, 400, source);
    }

    if (username == "demo" && password == "demo") {
      return json(demoAcc, 200, source);
    }

    // Function to simulate getRequestSession (you need to implement this)
    const session = await getRequestSession(username, password);

    if (session == "pass error") {
      return json({ error: "Incorrect username or password" }, 400, source);
    }

    // Fetch the page content
    const response = await session.get(
      "https://hac.friscoisd.org/HomeAccess/Content/Student/Assignments.aspx"
    );
    const coursesPageContent = response.data;

    // Sample coursesPageContent
    // Parse the HTML using cheerio
    const $ = cheerio.load(coursesPageContent);

    // Initialize the result JSON object
    let courses = [];

    // Function to parse each class and its assignments
    function parseClass(index, element) {
      const newCourse = {
        name: "",
        grade: "",
        lastUpdated: "",
        assignments: [],
      };

      // Load the container for each course
      const courseContainer = $(element);

      // Extract class name, last updated, and grade
      const headerContainer = courseContainer.find(
        ".sg-header.sg-header-square"
      );

      newCourse.name = headerContainer
        .find("a.sg-header-heading")
        .text()
        .trim();

      newCourse.lastUpdated = headerContainer
        .find("span.sg-header-sub-heading")
        .text()
        .replace("(Last Updated: ", "")
        .replace(")", "")
        .trim();

      const gradeText = headerContainer
        .find("span.sg-header-heading.sg-right")
        .text()
        .trim();
      newCourse.grade = gradeText
        .replace("Student Grades ", "")
        .replace("%", "")
        .trim();

      // Extract assignments for the course
      const assignmentRows = courseContainer.find(
        ".sg-content-grid tr.sg-asp-table-data-row"
      );

      assignmentRows.each((i, row) => {
        const tds = $(row).find("td");
        const assignment = {
          name: $(tds[2]).find("a").text().trim(),
          category: $(tds[3]).text().trim(),
          dateAssigned: $(tds[1]).text().trim(),
          dateDue: $(tds[0]).text().trim(),
          score: $(tds[4]).text().trim(),
          totalPoints: $(tds[5]).text().trim(),
        };

        newCourse.assignments.push(assignment);
      });

      courses.push(newCourse);
    }

    let periodNumber = Number(
      $("#plnMain_ddlReportCardRuns").val().substring(0, 1)
    );

    // Iterate over each class container and parse its details
    $(".AssignmentClass").each(parseClass);
    // ------Formating the courses and adding weights------
    for (let i = 0; i < courses.length; i++) {
      courses[i].grade = Number(courses[i].grade);
      let apply = false;
      for (let w = 0; w < courses[i].assignments.length; w++) {
        if (
          (Number(courses[i].assignments[w].score) ||
            Number(courses[i].assignments[w].score) == 0) &&
          courses[i].assignments[w].score !== ""
        ) {
          courses[i].assignments[w].score = String(
            Number(courses[i].assignments[w].score)
          );
        }
        if (
          (Number(courses[i].assignments[w].totalPoints) ||
            Number(courses[i].assignments[w].totalPoints) == 0) &&
          courses[i].assignments[w].totalPoints !== ""
        ) {
          courses[i].assignments[w].totalPoints = String(
            Number(courses[i].assignments[w].totalPoints)
          );
        }
        if (
          courses[i].assignments[w].category == "Assessment of Learning" &&
          Number(courses[i].assignments[w].score)
        ) {
          apply = true;
        }
      }

      // removing the averages of AOLs and PGs
      const tempAssignments = [];
      for (let nm = 0; nm < courses[i].assignments.length; nm++) {
        if (!(courses[i].assignments[nm]["name"] === "")) {
          tempAssignments.push(courses[i].assignments[nm]);
        }
      }
      courses[i].assignments = tempAssignments;
      // --------------------------------------

      let [courseCode, courseName] = courses[i].name.split(" - ");
      courseName = courseName.slice(1, courseName.length).trim();
      courseCode = courseCode.substring(0, 8);
      courses[i].name = courseName;
      courses[i]["code"] = courseCode;
      if (apply) {
        if (getCouseWeight(courseCode)) {
          courses[i]["weights"] = getCouseWeight(courseCode);
        } else {
          courses[i]["weights"] = {
            weight: 5.0,
            multiplier: 1,
          };
        }
      } else {
        courses[i]["weights"] = {
          weight: 0,
        };
      }
    }
    // --------------------------------
    return json({ classes: courses, periodNumber }, 200, source);
  } catch (error) {
    console.error("Error:", error);
    return json({ error: "Something went wrong" }, 500, source);
  }
}

export const GET = handler;
export const POST = handler;
