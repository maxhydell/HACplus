"use client";

import { useMemo, useState } from "react";
import {
  initialSnapshot,
  applySnapshot,
  calculateEstimate,
  createMockSnapshot,
  formatGrade,
} from "@/lib/synthetic-grade-model";
import "./prototype.css";

const initialEvents = [
  { id: "ready", at: "2026-12-18T17:30:00.000Z", type: "info", title: "Prototype ready", detail: "Showing synthetic records only. No school account is connected." },
];

export default function PrototypeDashboard() {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [events, setEvents] = useState(initialEvents);
  const [sourceStatus, setSourceStatus] = useState("idle");
  const [scenarioOpen, setScenarioOpen] = useState(false);
  const [scenario, setScenario] = useState({ assignmentId: "b2", title: "Unit 4 assessment", category: "Assessments", earned: "18.5", possible: "20" });
  const [scenarioResult, setScenarioResult] = useState(null);
  const [activeView, setActiveView] = useState("home");

  const courses = snapshot.courses;
  const average = useMemo(() => {
    const values = courses.map((course) => course.grade.value).filter(Number.isFinite);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  }, [courses]);

  function addEvent(type, title, detail) {
    setEvents((current) => [{ id: `${Date.now()}-${Math.random()}`, at: new Date().toISOString(), type, title, detail }, ...current].slice(0, 8));
  }

  function runMockCheck(kind) {
    setSourceStatus("checking");
    const incoming = createMockSnapshot(snapshot, kind);
    const outcome = applySnapshot(snapshot, incoming);
    setSnapshot(outcome.snapshot);
    setSourceStatus(kind === "failure" ? "failed" : "idle");
    if (outcome.accepted && kind === "new") addEvent("success", "New synthetic grade", `Biology · ${incoming.assignment.name} (${incoming.assignment.id}) received 24 / 25.`);
    if (outcome.accepted && kind === "correction") addEvent("correction", "Correction recorded", `Algebra II · Quiz 3 changed to ${incoming.earned} / ${incoming.possible}.`);
    if (!outcome.accepted && kind !== "failure") addEvent("neutral", outcome.reason, "No grade change was detected. The accepted snapshot and its timestamp were preserved.");
    if (kind === "failure") addEvent("warning", "Source check failed", "No snapshot was applied. Existing grades remain unchanged.");
  }

  function runWhatIf(event) {
    event.preventDefault();
    const course = courses.find((item) => item.id === "bio");
    const result = calculateEstimate({ course, ...scenario });
    setScenarioResult(result);
  }

  function resetScenario() {
    setScenario({ assignmentId: "b2", title: "Unit 4 assessment", category: "Assessments", earned: "18.5", possible: "20" });
    setScenarioResult(null);
    setScenarioOpen(false);
  }

  const selectedCourse = courses.find((course) => course.id === "bio");
  const categories = Object.keys(selectedCourse?.weights || {});

  return (
    <div className="pd-shell">
      <aside className="pd-sidebar">
        <a className="pd-brand" href="/prototype" aria-label="GradeMate prototype home"><span className="pd-brand-mark">G</span><span>GradeMate</span></a>
        <div className="pd-side-label">WORKSPACE</div>
        <button type="button" aria-label="Overview" aria-current={activeView === "home" ? "page" : undefined} className={`pd-nav ${activeView === "home" ? "active" : ""}`} onClick={() => setActiveView("home")}><span aria-hidden="true">▦</span> Overview</button>
        <button type="button" aria-label="Courses" aria-current={activeView === "courses" ? "page" : undefined} className={`pd-nav ${activeView === "courses" ? "active" : ""}`} onClick={() => setActiveView("courses")}><span aria-hidden="true">▤</span> Courses</button>
        <button type="button" aria-label="Activity" aria-current={activeView === "activity" ? "page" : undefined} className={`pd-nav ${activeView === "activity" ? "active" : ""}`} onClick={() => setActiveView("activity")}><span aria-hidden="true">◷</span> Activity</button>
        <div className="pd-sidebar-bottom"><span className="pd-avatar">ST</span><div><strong>Sample Student</strong><small>Synthetic profile</small></div></div>
      </aside>

      <main className="pd-main">
        <header className="pd-topbar"><div className="pd-breadcrumb">Workspace <span>/</span> {activeView === "home" ? "Overview" : activeView === "courses" ? "Courses" : "Activity"}</div><div className="pd-top-actions"><span className="pd-demo-pill">● Demo data only</span><a className="pd-upstream" href="https://github.com/tanushchauhan/GradeMate/tree/17d86a9c10a336cf058073cc1bc84936ade8022c" target="_blank" rel="noreferrer">Upstream reference ↗</a></div></header>

        <div className="pd-content">
          <section className="pd-heading-row"><div><p className="pd-eyebrow">PERSONAL GRADE DASHBOARD</p><h1>{activeView === "home" ? "Your progress, at a glance." : activeView === "courses" ? "Your courses" : "Recent activity"}</h1><p className="pd-subtitle">A clearer view of the work behind your grades.</p></div><div className="pd-freshness"><span className="pd-live-dot"/><div><strong>Last successful snapshot</strong><small>{new Date(snapshot.capturedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small></div></div></section>

          <section className="pd-connection-banner"><div className="pd-connection-icon">⌁</div><div><strong>Prototype source · simulated snapshots</strong><p>Not connected to a school or portal. Not instant. A future authorized source could publish protected hourly snapshots.</p></div><span className="pd-connection-status">NOT CONNECTED</span></section>

          {activeView === "home" && <>
            <section className="pd-stats-grid">
              <article className="pd-card pd-stat-card"><div className="pd-stat-top"><span>Current average</span><span className="pd-stat-icon">↗</span></div><strong className="pd-stat-value">{average === null ? "—" : `${average.toFixed(1)}%`}</strong><small>Across courses with numeric grades</small></article>
              <article className="pd-card pd-stat-card"><div className="pd-stat-top"><span>Active courses</span><span className="pd-stat-icon">▤</span></div><strong className="pd-stat-value">{courses.length}</strong><small>Synthetic sample schedule</small></article>
              <article className="pd-card pd-stat-card"><div className="pd-stat-top"><span>Snapshot status</span><span className="pd-stat-icon">◷</span></div><strong className="pd-stat-value pd-status-value">{sourceStatus === "failed" ? "Check failed" : "Up to date"}</strong><small>Latest accepted snapshot retained</small></article>
            </section>
            <section className="pd-main-grid">
              <article className="pd-card pd-courses-card"><div className="pd-card-heading"><div><h2>Course grades</h2><p>Latest accepted synthetic snapshot</p></div><button className="pd-text-button" onClick={() => setActiveView("courses")}>View all →</button></div>
                <div className="pd-course-list">{courses.map((course) => <div className="pd-course-row" key={course.id}><div className={`pd-course-icon ${course.color}`}>{course.short}</div><div className="pd-course-info"><strong>{course.name}</strong><small>{course.teacher} · {course.assignments.length} assignments</small><div className="pd-progress-track"><span style={{ width: `${Math.max(0, Math.min(100, course.grade.value ?? 0))}%` }}/></div></div><div className="pd-grade-block"><strong>{formatGrade(course.grade)}</strong><small>{course.grade.precisionLabel}</small></div></div>)}</div>
              </article>
              <article className="pd-card pd-snapshot-card"><div className="pd-card-heading"><div><h2>Snapshot controls</h2><p>Test how incoming data is handled</p></div><span className="pd-sim-tag">SIMULATED</span></div><div className="pd-snapshot-actions"><button onClick={() => runMockCheck("new")}><span className="pd-action-symbol">＋</span><span><strong>New grade</strong><small>Accept a newer source snapshot</small></span><b>→</b></button><button onClick={() => runMockCheck("correction")}><span className="pd-action-symbol">↻</span><span><strong>Grade correction</strong><small>Apply a later correction revision</small></span><b>→</b></button><button onClick={() => runMockCheck("duplicate")}><span className="pd-action-symbol">＝</span><span><strong>Duplicate snapshot</strong><small>Ignore an already processed copy</small></span><b>→</b></button><button onClick={() => runMockCheck("stale")}><span className="pd-action-symbol">◷</span><span><strong>Stale snapshot</strong><small>Ignore older incoming data</small></span><b>→</b></button><button onClick={() => runMockCheck("failure")}><span className="pd-action-symbol">!</span><span><strong>Source failure</strong><small>Keep the last successful grades</small></span><b>→</b></button></div></article>
            </section>
            <section className="pd-card pd-whatif-card"><div className="pd-card-heading"><div><h2>What-if estimate</h2><p>Try a hypothetical assignment without changing original grades.</p></div><span className="pd-estimate-tag">ESTIMATE ONLY</span></div>{!scenarioOpen ? <div className="pd-whatif-intro"><div className="pd-whatif-graphic">ƒx</div><div><strong>Explore a possible score</strong><p>Add or edit a sample assignment and see an estimate using configured category weights.</p></div><button className="pd-primary-button" onClick={() => setScenarioOpen(true)}>Open what-if tool</button></div> : <form className="pd-scenario-form" onSubmit={runWhatIf}><label>Scenario action<select aria-label="Assignment to replace" value={scenario.assignmentId} onChange={(e) => { const assignment = selectedCourse.assignments.find((item) => item.id === e.target.value); setScenario({ ...scenario, assignmentId: e.target.value, ...(assignment ? { title: assignment.name, category: assignment.category, earned: String(assignment.earned ?? ""), possible: String(assignment.possible ?? "") } : { title: "Unit review", category: "Assessments", earned: "18.5", possible: "20" }) }); }}><option value="">Add a hypothetical assignment</option>{selectedCourse.assignments.map((assignment) => <option key={assignment.id} value={assignment.id}>Replace: {assignment.name} ({assignment.id})</option>)}</select></label><label>Assignment title<input value={scenario.title} onChange={(e) => setScenario({ ...scenario, title: e.target.value })} /></label><label>Category<select value={scenario.category} onChange={(e) => setScenario({ ...scenario, category: e.target.value })}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label><label>Points earned<input inputMode="decimal" type="number" step="0.01" min="0" value={scenario.earned} onChange={(e) => setScenario({ ...scenario, earned: e.target.value })} /></label><label>Points possible<input inputMode="decimal" type="number" step="0.01" min="0.01" value={scenario.possible} onChange={(e) => setScenario({ ...scenario, possible: e.target.value })} /></label><div className="pd-scenario-actions"><button type="submit" className="pd-primary-button">Calculate estimate</button><button type="button" className="pd-secondary-button" onClick={resetScenario}>Reset scenario</button></div>{scenarioResult && <div className={`pd-result ${scenarioResult.available ? "" : "pd-result-muted"}`} role="status">{scenarioResult.available ? <><strong>Estimated course grade: ~{scenarioResult.grade.toFixed(2)}%</strong><p>{scenarioResult.note}</p></> : <><strong>Estimate unavailable</strong><p>{scenarioResult.note}</p></>}</div>}</form>}</section>
          </>}

          {activeView === "courses" && <section className="pd-card pd-courses-card"><div className="pd-card-heading"><div><h2>All courses</h2><p>Course and assignment detail from the accepted snapshot</p></div></div>{courses.map((course) => <div className="pd-course-detail" key={course.id}><div className="pd-course-detail-head"><div className={`pd-course-icon ${course.color}`}>{course.short}</div><div><strong>{course.name}</strong><small>{course.teacher}</small></div><b>{formatGrade(course.grade)}</b></div><div className="pd-assignment-table"><div className="pd-assignment-head"><span>Assignment</span><span>Category</span><span>Score</span></div>{course.assignments.map((assignment) => <div className="pd-assignment-row" key={assignment.id}><span>{assignment.name}</span><span>{assignment.category}</span><span>{assignment.earned === null ? "Missing" : `${assignment.earned} / ${assignment.possible}`}</span></div>)}</div></div>)}</section>}
          {activeView === "activity" && <section className="pd-card pd-activity-card"><div className="pd-card-heading"><div><h2>In-app events</h2><p>Simulated notifications · no Web Push is configured</p></div><span className="pd-sim-tag">LOCAL DEMO</span></div><div className="pd-event-list">{events.map((event) => <div className="pd-event" key={event.id}><span className={`pd-event-dot ${event.type}`}/><div><strong>{event.title}</strong><p>{event.detail}</p><small>{new Date(event.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small></div></div>)}</div></section>}

          <footer className="pd-footer"><span>Personal Grade Dashboard · Synthetic prototype</span><span>Sample data only · No account required · UI inspiration only: <a href="https://github.com/shadcn-ui/ui" target="_blank" rel="noreferrer">shadcn/ui</a>, <a href="https://github.com/tailwindlabs/tailwindcss" target="_blank" rel="noreferrer">Tailwind</a>, <a href="https://github.com/recharts/recharts" target="_blank" rel="noreferrer">Recharts</a>, <a href="https://github.com/radix-ui/primitives" target="_blank" rel="noreferrer">Radix</a> (all MIT; no source copied).</span></footer>
        </div>
      </main>
    </div>
  );
                                                                                               }
