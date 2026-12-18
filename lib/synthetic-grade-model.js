/** Synthetic-only grade state. No network clients or school endpoints live here. */
export const initialSnapshot = {
  id: "snapshot-100",
  capturedAt: "2026-12-18T17:30:00.000Z",
  sequence: 100,
  successful: true,
  courses: [
    { id: "bio", name: "Biology", short: "BI", teacher: "Ms. Parker", color: "mint", grade: { value: 92.5, precision: "exact", precisionLabel: "Native exact" }, weights: { Assessments: 0.6, Practice: 0.25, Projects: 0.15 }, assignments: [{ id: "b1", name: "Cell structure lab", category: "Practice", earned: 19, possible: 20 }, { id: "b2", name: "Unit 4 assessment", category: "Assessments", earned: 45, possible: 50 }, { id: "b0", name: "Model project", category: "Projects", earned: 14, possible: 15 }] },
    { id: "alg", name: "Algebra II", short: "A2", teacher: "Mr. Reed", color: "lavender", grade: { value: 88, precision: "rounded", precisionLabel: "Rounded by source" }, weights: { Assessments: 0.7, Practice: 0.2, Projects: 0.1 }, assignments: [{ id: "a1", name: "Quiz 3", category: "Assessments", earned: 17, possible: 20 }, { id: "a2", name: "Practice set 8", category: "Practice", earned: 10, possible: 10 }, { id: "a3", name: "Mini project", category: "Projects", earned: 9, possible: 10 }] },
    { id: "history", name: "World History", short: "WH", teacher: "Dr. Ellis", color: "peach", grade: { value: null, precision: "missing", precisionLabel: "Precision unavailable" }, weights: null, assignments: [{ id: "h1", name: "Primary source notes", category: "Uncategorized", earned: null, possible: null }] },
    { id: "english", name: "English Literature", short: "EL", teacher: "Ms. Kim", color: "blue", grade: { value: 95.25, precision: "exact", precisionLabel: "Native exact" }, weights: { Assessments: 0.5, Practice: 0.2, Projects: 0.3 }, assignments: [{ id: "e1", name: "Close reading", category: "Assessments", earned: 38.1, possible: 40 }, { id: "e2", name: "Reading journal", category: "Practice", earned: 18, possible: 20 }, { id: "e3", name: "Character essay", category: "Projects", earned: 27, possible: 30 }] },
  ],
};

const clone = (value) => JSON.parse(JSON.stringify(value));

// Fixtures use relative sequence offsets so the UI can replay the same event types
// repeatedly while producing unique, monotonically increasing snapshot identities.
export const demoSnapshots = {
  new: { offset: 1, event: "new", courseId: "bio", assignment: { id: "b3", name: "Lab report", category: "Projects", earned: 24, possible: 25 } },
  correction: { offset: 2, event: "correction", courseId: "alg", assignmentId: "a1", earned: 19, possible: 20 },
  duplicate: { offset: 0, event: "duplicate" },
  stale: { offset: -1, event: "stale" },
  failure: { offset: 1, event: "failure", successful: false },
};

/** Build a fresh timestamped incoming event. Repeated demo clicks are distinct revisions. */
export function createMockSnapshot(current, kind, now = new Date()) {
  const fixture = demoSnapshots[kind];
  if (!fixture) throw new Error(`Unknown mock snapshot kind: ${kind}`);
  const sequence = kind === "duplicate" ? current.sequence : kind === "stale" ? current.sequence - 1 : current.sequence + 1;
  const capturedAt = kind === "stale"
    ? new Date(new Date(current.capturedAt).getTime() - 60 * 60 * 1000).toISOString()
    : new Date(now).toISOString();
  const incoming = {
    ...clone(fixture),
    id: kind === "duplicate" ? current.id : `snapshot-${sequence}-${new Date(now).getTime()}`,
    sequence,
    capturedAt,
    successful: fixture.successful !== false,
  };

  if (kind === "new") {
    const biology = current.courses.find((course) => course.id === "bio");
    const nextIndex = biology?.assignments.filter((assignment) => /^b\d+$/.test(assignment.id)).length ?? 3;
    incoming.assignment = {
      id: `b${nextIndex}`,
      name: `Lab report ${Math.max(1, nextIndex - 2)}`,
      category: "Projects",
      earned: 24,
      possible: 25,
    };
  }
  if (kind === "correction") {
    const algebra = current.courses.find((course) => course.id === "alg");
    const quiz = algebra?.assignments.find((assignment) => assignment.id === "a1");
    const isAlreadyFirstCorrection = quiz?.earned === 19 && quiz?.possible === 20;
    incoming.earned = isAlreadyFirstCorrection ? 18 : 19;
    incoming.possible = 20;
  }
  return incoming;
}

/** Only newer, successful snapshots with a real grade change mutate accepted state. */
export function applySnapshot(current, incoming) {
  if (!incoming?.successful) return { snapshot: current, accepted: false, changed: false, reason: "Source check failed" };
  if (incoming.sequence <= current.sequence || incoming.id === current.id) {
    return { snapshot: current, accepted: false, changed: false, reason: incoming.sequence === current.sequence ? "Duplicate snapshot ignored" : "Stale snapshot ignored" };
  }

  const course = current.courses.find((item) => item.id === incoming.courseId);
  if (incoming.event === "new") {
    if (!course || !incoming.assignment || course.assignments.some((item) => item.id === incoming.assignment.id)) {
      return { snapshot: current, accepted: false, changed: false, reason: "No new assignment change; refresh ignored" };
    }
  }
  if (incoming.event === "correction") {
    const assignment = course?.assignments.find((item) => item.id === incoming.assignmentId);
    if (!assignment) return { snapshot: current, accepted: false, changed: false, reason: "Correction target not found; refresh ignored" };
    if (assignment.earned === incoming.earned && assignment.possible === incoming.possible) {
      return { snapshot: current, accepted: false, changed: false, reason: "No grade change; refresh ignored" };
    }
  }

  const next = clone(current);
  next.id = incoming.id;
  next.sequence = incoming.sequence;
  next.capturedAt = incoming.capturedAt;
  const nextCourse = next.courses.find((item) => item.id === incoming.courseId);
  if (incoming.event === "new" && nextCourse) nextCourse.assignments.push(clone(incoming.assignment));
  if (incoming.event === "correction" && nextCourse) {
    const assignment = nextCourse.assignments.find((item) => item.id === incoming.assignmentId);
    assignment.earned = incoming.earned;
    assignment.possible = incoming.possible;
  }
  return { snapshot: next, accepted: true, changed: true, reason: incoming.event === "correction" ? "Correction applied" : "New snapshot accepted" };
}

export function formatGrade(grade) {
  if (!grade || grade.precision === "missing" || !Number.isFinite(grade.value)) return "—";
  if (grade.precision === "rounded") return `≈ ${grade.value.toFixed(0)}%`;
  return `${String(grade.value)}%`;
}

/** Weighted estimate; optionally replaces one existing assignment by stable ID. Never mutates source data. */
export function calculateEstimate({ course, title, category, earned, possible, assignmentId = "" }) {
  const pointsEarned = Number(earned);
  const pointsPossible = Number(possible);
  if (!course || !course.weights) return { available: false, note: "This course has no configured category weights. Original grades were not changed." };
  if (!title?.trim() || !Number.isFinite(pointsEarned) || !Number.isFinite(pointsPossible) || pointsPossible <= 0 || pointsEarned < 0 || pointsEarned > pointsPossible) {
    return { available: false, note: "Enter a title and valid points (earned must be between 0 and possible). Original grades were not changed." };
  }
  const replacement = assignmentId ? course.assignments.find((item) => item.id === assignmentId) : null;
  if (assignmentId && !replacement) return { available: false, note: "The assignment selected for replacement was not found. Original grades were not changed." };
  const weights = Object.values(course.weights);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (Math.abs(totalWeight - 1) > 0.000001 || !Object.hasOwn(course.weights, category)) return { available: false, note: "A complete weight for this category is not configured. Original grades were not changed." };

  const simulated = {};
  for (const assignment of course.assignments) {
    if (assignment.earned !== null && Number(assignment.possible) > 0) {
      const bucket = simulated[assignment.category] || { earned: 0, possible: 0 };
      bucket.earned += Number(assignment.earned);
      bucket.possible += Number(assignment.possible);
      simulated[assignment.category] = bucket;
    }
  }

  // Remove the replaced record from its original category before adding its hypothetical replacement.
  if (replacement && replacement.earned !== null && Number(replacement.possible) > 0) {
    const oldBucket = simulated[replacement.category];
    if (oldBucket) {
      oldBucket.earned -= Number(replacement.earned);
      oldBucket.possible -= Number(replacement.possible);
    }
  }
  const categoryPoints = simulated[category] || { earned: 0, possible: 0 };
  categoryPoints.earned += pointsEarned;
  categoryPoints.possible += pointsPossible;
  simulated[category] = categoryPoints;

  let grade = 0;
  for (const [name, weight] of Object.entries(course.weights)) {
    const bucket = simulated[name];
    if (!bucket || bucket.possible <= 0) return { available: false, note: `Not enough recorded work in ${name} to make a weighted estimate. Original grades were not changed.` };
    grade += (bucket.earned / bucket.possible) * 100 * weight;
  }
  const action = replacement ? `replaces “${replacement.name}” (${replacement.id}) with hypothetical “${title.trim()}”` : `adds hypothetical “${title.trim()}”`;
  return { available: true, grade, note: `${action} (${pointsEarned} / ${pointsPossible}) in ${category}. This is an estimate only; original grades and assignments are unchanged.`, replacedAssignmentId: replacement?.id ?? null };
}
