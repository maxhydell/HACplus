import assert from 'node:assert/strict';
const modelSource = await (await import('node:fs/promises')).readFile(new URL('../lib/synthetic-grade-model.js', import.meta.url), 'utf8');
const { initialSnapshot, applySnapshot, calculateEstimate, createMockSnapshot, formatGrade } = await import(`data:text/javascript;base64,${Buffer.from(modelSource).toString('base64')}`);

const clone = (value) => structuredClone(value);
let state = clone(initialSnapshot);
const frozenSource = Object.freeze(clone(initialSnapshot.courses[0]));

// First and second New grade clicks must create two distinct rows and snapshots.
let firstNew = createMockSnapshot(state, 'new', new Date('2026-12-18T18:00:00.000Z'));
let first = applySnapshot(state, firstNew);
assert.equal(first.accepted, true);
assert.equal(first.snapshot.courses[0].assignments.length, 4);
assert.equal(firstNew.assignment.id, 'b3');
state = first.snapshot;
let secondNew = createMockSnapshot(state, 'new', new Date('2026-12-18T18:01:00.000Z'));
let second = applySnapshot(state, secondNew);
assert.equal(second.accepted, true);
assert.equal(second.snapshot.courses[0].assignments.length, 5);
assert.equal(secondNew.assignment.id, 'b4');
assert.notEqual(firstNew.assignment.id, secondNew.assignment.id);
state = second.snapshot;

// Repeated correction clicks must make distinct actual score changes.
let correction1 = createMockSnapshot(state, 'correction', new Date('2026-12-18T18:02:00.000Z'));
let corrected1 = applySnapshot(state, correction1);
assert.equal(corrected1.accepted, true);
assert.equal(corrected1.snapshot.courses[1].assignments[0].earned, 19);
state = corrected1.snapshot;
let correction2 = createMockSnapshot(state, 'correction', new Date('2026-12-18T18:03:00.000Z'));
let corrected2 = applySnapshot(state, correction2);
assert.equal(corrected2.accepted, true);
assert.equal(corrected2.snapshot.courses[1].assignments[0].earned, 18);
state = corrected2.snapshot;

// A newer incoming revision with identical score is a no-op, not a correction event.
const unchanged = createMockSnapshot(state, 'correction', new Date('2026-12-18T18:04:00.000Z'));
unchanged.earned = 18;
unchanged.possible = 20;
const noOp = applySnapshot(state, unchanged);
assert.equal(noOp.accepted, false);
assert.equal(noOp.changed, false);
assert.equal(noOp.snapshot, state);
assert.match(noOp.reason, /No grade change/);

for (const kind of ['duplicate', 'stale', 'failure']) {
  const incoming = createMockSnapshot(state, kind, new Date('2026-12-18T18:05:00.000Z'));
  const result = applySnapshot(state, incoming);
  assert.equal(result.accepted, false);
  assert.equal(result.snapshot, state);
}

// Exact precision is preserved rather than padded; rounded and missing remain explicit.
assert.equal(formatGrade({ value: 92.5, precision: 'exact' }), '92.5%');
assert.equal(formatGrade({ value: 95.25, precision: 'exact' }), '95.25%');
assert.equal(formatGrade({ value: 88, precision: 'rounded' }), '≈ 88%');
assert.equal(formatGrade({ value: null, precision: 'missing' }), '—');

// Replacing by ID subtracts the original assignment before adding the hypothetical replacement.
const course = clone(initialSnapshot.courses[0]);
const original = JSON.stringify(course);
const replace = calculateEstimate({ course, assignmentId: 'b2', title: 'Unit 4 assessment revised', category: 'Assessments', earned: '18.5', possible: '20' });
assert.equal(replace.available, true);
assert.equal(replace.replacedAssignmentId, 'b2');
assert.match(replace.note, /replaces.*b2/);
assert.equal(JSON.stringify(course), original, 'replacement does not mutate the original course');
assert.equal(Object.isFrozen(frozenSource), true);

// Add mode remains available and is also non-mutating.
const add = calculateEstimate({ course, assignmentId: '', title: 'Unit review', category: 'Assessments', earned: '18.5', possible: '20' });
assert.equal(add.available, true);
assert.equal(add.replacedAssignmentId, null);
assert.equal(JSON.stringify(course), original);
const missingTarget = calculateEstimate({ course, assignmentId: 'missing-id', title: 'Replacement', category: 'Assessments', earned: '10', possible: '10' });
assert.equal(missingTarget.available, false);
const missingWeights = calculateEstimate({ course: initialSnapshot.courses[2], title: 'Quiz', category: 'Assessments', earned: '8', possible: '10' });
assert.equal(missingWeights.available, false);

console.log('PASS two New grade clicks add distinct b3 and b4 rows');
console.log('PASS two correction clicks apply distinct 17→19→18 score changes');
console.log('PASS identical-score refresh is rejected as a no-op');
console.log('PASS duplicate, stale and failed snapshots preserve accepted state');
console.log('PASS exact source precision preserved; rounded and missing values labeled');
console.log('PASS what-if replacement targets assignment by ID and leaves original course byte-identical');
console.log('PASS add-only what-if mode remains non-mutating');
console.log('PASS missing replacement target and missing category weights are guarded');
