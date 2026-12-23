export const snapshotBridgeEnabled = process.env.NEXT_PUBLIC_SNAPSHOT_BRIDGE_ENABLED === "true";

export function toDashboardSnapshot(record) {
  if (!record || typeof record.snapshot_id !== "string" || typeof record.source_checked_at !== "string" || !Array.isArray(record.courses)) throw new Error("Invalid protected snapshot response");
  return { id: record.snapshot_id, capturedAt: record.source_checked_at, sequence: record.source_sequence ?? Date.parse(record.source_checked_at), successful: true,
    courses: record.courses.map((course, index) => ({ id: course.id, name: course.name, short: course.name.split(/\s+).map(p => p[0]).join("").slice(0,2).toUpperCase(), teacher: "Not provided", color: ["mint","lavender","peach","blue"][index % 4],
      grade: course.grade.value === null ? { value: null, precision: "missing", precisionLabel: "Precision unavailable" } : { value: Number(course.grade.value), precision: "exact", precisionLabel: `Source precision: ${course.grade.precision} decimal places` },
      ...(course.weights ? { weights: Object.fromEntries(Object.entries(course.weights).map(([k,v]) => [k,Number(v)])) } : { weights: null }),
      assignments: course.assignments.map(a => ({ id: a.id, name: a.name, category: a.category, earned: a.score ? Number(a.score.earned) : null, possible: a.score ? Number(a.score.possible) : null })) })) };
}
export async function readLatestProtectedSnapshot(fetchImpl = fetch) {
  const response = await fetchImpl("/api/prototype-snapshot/latest", { method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error", headers: { accept: "application/json", "cache-control": "no-cache" } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Protected snapshot read failed");
  return toDashboardSnapshot(await response.json());
}
