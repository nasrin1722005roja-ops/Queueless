const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ISSUE_DURATIONS,
  getInConsultationRemaining,
  computeEnrichedPatients,
  pickBestAvailableDoctor
} = require("../src/utils/queueLogic");

test("ISSUE_DURATIONS matches rule-based durations", () => {
  assert.equal(ISSUE_DURATIONS["Fever"], 8);
  assert.equal(ISSUE_DURATIONS["Headache"], 10);
  assert.equal(ISSUE_DURATIONS["Fracture"], 45);
  assert.equal(ISSUE_DURATIONS["Minor Injury"], 15);
  assert.equal(ISSUE_DURATIONS["General Checkup"], 10);
  assert.equal(ISSUE_DURATIONS["Other"], 15);
});

test("getInConsultationRemaining adjusts by elapsed minutes with min 1m", () => {
  const now = 1_000_000_000;
  const p = { status: "In Consultation", duration_minutes: 10, consultation_started_at: now - 4 * 60000 };
  assert.equal(getInConsultationRemaining(p, now), 6);

  const overdue = { status: "In Consultation", duration_minutes: 10, consultation_started_at: now - 25 * 60000 };
  assert.equal(getInConsultationRemaining(overdue, now), 1);
});

test("computeEnrichedPatients calculates per-doctor wait times, excludes Completed, and respects priority", () => {
  const now = 1_000_000_000;
  const doctors = [
    { id: 1, name: "Dr. A", specialty: "Gen", is_available: 1, online_available: 1 },
    { id: 2, name: "Dr. B", specialty: "Ortho", is_available: 1, online_available: 0 }
  ];
  const patients = [
    { id: 1, token: "Q-001", doctor_id: 1, status: "Completed", duration_minutes: 45, is_priority: 0, queue_position: 1 },
    { id: 2, token: "Q-002", doctor_id: 1, status: "In Consultation", duration_minutes: 10, consultation_started_at: now - 3 * 60000, is_priority: 0, queue_position: 2 },
    { id: 3, token: "Q-003", doctor_id: 1, status: "Waiting", duration_minutes: 8, is_priority: 0, queue_position: 3 },
    { id: 4, token: "Q-004", doctor_id: 1, status: "Waiting", duration_minutes: 15, is_priority: 1, queue_position: 4 },
    { id: 5, token: "Q-005", doctor_id: 2, status: "Waiting", duration_minutes: 10, is_priority: 0, queue_position: 1 }
  ];

  const enriched = computeEnrichedPatients(doctors, patients, now);
  const byToken = Object.fromEntries(enriched.map((p) => [p.token, p]));

  assert.equal(byToken["Q-001"].estimated_wait_minutes, 0);
  assert.equal(byToken["Q-002"].remaining_minutes, 7);
  // Priority patient Q-004 goes before Q-003
  assert.equal(byToken["Q-004"].patients_ahead, 1);
  assert.equal(byToken["Q-004"].estimated_wait_minutes, 7);
  // Q-003 waits for Q-002 remaining (7) + Q-004 (15) = 22
  assert.equal(byToken["Q-003"].patients_ahead, 2);
  assert.equal(byToken["Q-003"].estimated_wait_minutes, 22);
  // Dr. B's queue is independent
  assert.equal(byToken["Q-005"].patients_ahead, 0);
  assert.equal(byToken["Q-005"].estimated_wait_minutes, 0);

  const best = pickBestAvailableDoctor(doctors, enriched);
  assert.equal(best.id, 2);
});
