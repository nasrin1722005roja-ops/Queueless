const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const { requireAuth, requireRole } = require("../middleware/auth");
const {
  ISSUE_DURATIONS,
  getIssueDuration,
  sortWaitingQueue,
  computeEnrichedPatients,
  getDoctorQueueSummary,
  pickBestAvailableDoctor
} = require("../utils/queueLogic");

const router = express.Router();

function loadQueueSnapshot() {
  const doctors = db.prepare("SELECT * FROM doctors ORDER BY id ASC").all();
  const patients = db.prepare("SELECT * FROM patients ORDER BY id ASC").all();
  const enriched = computeEnrichedPatients(doctors, patients);
  return { doctors, patients, enriched };
}

function generateNextToken() {
  const rows = db.prepare("SELECT token FROM patients").all();
  let maxNum = 0;
  for (const r of rows) {
    const match = /^Q-(\d+)$/i.exec(r.token);
    if (match) {
      maxNum = Math.max(maxNum, parseInt(match[1], 10));
    }
  }
  return `Q-${String(maxNum + 1).padStart(3, "0")}`;
}

router.get("/issues", (req, res) => {
  res.json({ issues: ISSUE_DURATIONS });
});

router.get("/doctors", (req, res) => {
  const { doctors, enriched } = loadQueueSnapshot();
  const summaries = doctors.map((d) => getDoctorQueueSummary(d.id, doctors, enriched));
  res.json({ doctors: summaries });
});

router.get("/queue", (req, res) => {
  const { doctorId, status } = req.query;
  let { enriched } = loadQueueSnapshot();

  if (doctorId && doctorId !== "all") {
    enriched = enriched.filter((p) => p.doctor_id === Number(doctorId));
  }
  if (status && status !== "all") {
    if (status === "active") {
      enriched = enriched.filter((p) => p.status !== "Completed");
    } else {
      enriched = enriched.filter((p) => p.status === status);
    }
  }

  res.json({ patients: enriched, serverTime: Date.now() });
});

router.get("/tokens/:token", (req, res) => {
  const code = String(req.params.token || "").trim().toUpperCase();
  const { enriched } = loadQueueSnapshot();
  const found = enriched.find((p) => p.token.toUpperCase() === code);
  if (!found) {
    return res.status(404).json({ error: `Token ${code} not found` });
  }
  res.json({ patient: found, serverTime: Date.now() });
});

router.post("/patients", (req, res) => {
  const { name, age, phone, issue_type, issue_description, doctor_id } = req.body || {};

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Patient name is required" });
  }
  const parsedAge = Number(age);
  if (age === undefined || age === null || Number.isNaN(parsedAge) || parsedAge < 0 || parsedAge > 120) {
    return res.status(400).json({ error: "Valid age between 0 and 120 is required" });
  }
  if (!phone || String(phone).trim().length < 5) {
    return res.status(400).json({ error: "Valid phone number is required" });
  }
  const validIssues = Object.keys(ISSUE_DURATIONS);
  const issue = validIssues.includes(issue_type) ? issue_type : null;
  if (!issue) {
    return res.status(400).json({ error: `Invalid health issue. Choose one of: ${validIssues.join(", ")}` });
  }

  const { doctors, enriched } = loadQueueSnapshot();
  let targetDoctor = null;

  if (doctor_id && doctor_id !== "auto") {
    targetDoctor = doctors.find((d) => d.id === Number(doctor_id));
    if (!targetDoctor) {
      return res.status(404).json({ error: "Selected doctor not found" });
    }
    if (!targetDoctor.is_available) {
      return res.status(400).json({ error: "Selected doctor is currently unavailable" });
    }
  } else {
    targetDoctor = pickBestAvailableDoctor(doctors, enriched);
    if (!targetDoctor) {
      return res.status(400).json({ error: "No doctors are currently available" });
    }
  }

  const token = generateNextToken();
  const duration = getIssueDuration(issue);
  const maxPosRow = db
    .prepare("SELECT COALESCE(MAX(queue_position), 0) AS maxPos FROM patients WHERE doctor_id = ? AND status = 'Waiting'")
    .get(targetDoctor.id);
  const nextPos = (maxPosRow ? maxPosRow.maxPos : 0) + 1;

  const info = db
    .prepare(`
      INSERT INTO patients (token, name, age, phone, issue_type, issue_description, duration_minutes, doctor_id, status, is_priority, queue_position, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Waiting', 0, ?, ?)
    `)
    .run(
      token,
      String(name).trim(),
      parsedAge,
      String(phone).trim(),
      issue,
      String(issue_description || "").trim(),
      duration,
      targetDoctor.id,
      nextPos,
      Date.now()
    );

  const updated = loadQueueSnapshot().enriched.find((p) => p.id === Number(info.lastInsertRowid));
  res.status(201).json({ patient: updated });
});

router.patch("/patients/:id/status", requireAuth, requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  if (!["Waiting", "In Consultation", "Completed"].includes(status)) {
    return res.status(400).json({ error: "Invalid status" });
  }

  const patient = db.prepare("SELECT * FROM patients WHERE id = ?").get(id);
  if (!patient) {
    return res.status(404).json({ error: "Patient not found" });
  }

  const now = Date.now();
  if (status === "In Consultation") {
    db.prepare("UPDATE patients SET status = 'Completed', completed_at = ? WHERE doctor_id = ? AND status = 'In Consultation' AND id != ?")
      .run(now, patient.doctor_id, id);
    db.prepare("UPDATE patients SET status = 'In Consultation', consultation_started_at = ?, completed_at = NULL WHERE id = ?")
      .run(now, id);
  } else if (status === "Completed") {
    db.prepare("UPDATE patients SET status = 'Completed', completed_at = ? WHERE id = ?").run(now, id);
  } else {
    db.prepare("UPDATE patients SET status = 'Waiting', consultation_started_at = NULL, completed_at = NULL WHERE id = ?").run(id);
  }

  const updated = loadQueueSnapshot().enriched.find((p) => p.id === id);
  res.json({ patient: updated });
});

router.patch("/patients/:id/prioritize", requireAuth, requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  const patient = db.prepare("SELECT * FROM patients WHERE id = ?").get(id);
  if (!patient) {
    return res.status(404).json({ error: "Patient not found" });
  }
  if (patient.status !== "Waiting") {
    return res.status(400).json({ error: "Only waiting patients can be prioritized" });
  }

  const nextPriority = patient.is_priority ? 0 : 1;
  db.prepare("UPDATE patients SET is_priority = ? WHERE id = ?").run(nextPriority, id);
  const updated = loadQueueSnapshot().enriched.find((p) => p.id === id);
  res.json({ patient: updated });
});

router.patch("/patients/:id/reorder", requireAuth, requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  const direction = Number((req.body || {}).direction);
  if (![-1, 1].includes(direction)) {
    return res.status(400).json({ error: "direction must be -1 or 1" });
  }

  const patient = db.prepare("SELECT * FROM patients WHERE id = ?").get(id);
  if (!patient || patient.status !== "Waiting") {
    return res.status(400).json({ error: "Waiting patient not found" });
  }

  const peers = db
    .prepare("SELECT * FROM patients WHERE doctor_id = ? AND status = 'Waiting'")
    .all(patient.doctor_id)
    .sort(sortWaitingQueue);

  const idx = peers.findIndex((p) => p.id === id);
  const targetIdx = idx + direction;
  if (targetIdx < 0 || targetIdx >= peers.length) {
    return res.json({ patient: loadQueueSnapshot().enriched.find((p) => p.id === id) });
  }

  const swap = peers[targetIdx];
  db.prepare("UPDATE patients SET queue_position = ?, is_priority = ? WHERE id = ?")
    .run(swap.queue_position, swap.is_priority, patient.id);
  db.prepare("UPDATE patients SET queue_position = ? WHERE id = ?")
    .run(patient.queue_position, swap.id);

  const updated = loadQueueSnapshot().enriched.find((p) => p.id === id);
  res.json({ patient: updated });
});

router.patch("/patients/:id/reassign", requireAuth, requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  const doctorId = Number((req.body || {}).doctor_id);
  const patient = db.prepare("SELECT * FROM patients WHERE id = ?").get(id);
  if (!patient) {
    return res.status(404).json({ error: "Patient not found" });
  }
  const doc = db.prepare("SELECT * FROM doctors WHERE id = ?").get(doctorId);
  if (!doc) {
    return res.status(404).json({ error: "Target doctor not found" });
  }

  const maxPosRow = db
    .prepare("SELECT COALESCE(MAX(queue_position), 0) AS maxPos FROM patients WHERE doctor_id = ? AND status = 'Waiting'")
    .get(doctorId);

  db.prepare("UPDATE patients SET doctor_id = ?, queue_position = ? WHERE id = ?")
    .run(doctorId, (maxPosRow ? maxPosRow.maxPos : 0) + 1, id);

  const updated = loadQueueSnapshot().enriched.find((p) => p.id === id);
  res.json({ patient: updated });
});

router.delete("/patients/:id", requireAuth, requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare("DELETE FROM patients WHERE id = ?").run(id);
  if (info.changes === 0) {
    return res.status(404).json({ error: "Patient not found" });
  }
  res.json({ deleted: true });
});

router.post("/doctors", requireAuth, requireRole("admin"), (req, res) => {
  const { name, specialty, email, password, online_available } = req.body || {};
  if (!name || !String(name).trim() || !specialty || !String(specialty).trim()) {
    return res.status(400).json({ error: "Doctor name and specialty are required" });
  }

  const now = Date.now();
  let userId = null;

  if (email && String(email).trim()) {
    const normEmail = String(email).trim().toLowerCase();
    const exists = db.prepare("SELECT id FROM users WHERE email = ?").get(normEmail);
    if (exists) {
      return res.status(409).json({ error: "Email already in use" });
    }
    const pwd = password && String(password).length >= 6 ? String(password) : "doctor123";
    const hash = bcrypt.hashSync(pwd, 10);
    userId = db
      .prepare("INSERT INTO users (name, email, phone, password_hash, role, created_at) VALUES (?, ?, '', ?, 'doctor', ?)")
      .run(String(name).trim(), normEmail, hash, now).lastInsertRowid;
  }

  const docInfo = db
    .prepare("INSERT INTO doctors (user_id, name, specialty, is_available, online_available, created_at) VALUES (?, ?, ?, 1, ?, ?)")
    .run(userId, String(name).trim(), String(specialty).trim(), online_available ? 1 : 0, now);

  const doc = db.prepare("SELECT * FROM doctors WHERE id = ?").get(docInfo.lastInsertRowid);
  res.status(201).json({
    doctor: {
      ...doc,
      is_available: Boolean(doc.is_available),
      online_available: Boolean(doc.online_available)
    }
  });
});

router.patch("/doctors/:id", requireAuth, requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  const doc = db.prepare("SELECT * FROM doctors WHERE id = ?").get(id);
  if (!doc) {
    return res.status(404).json({ error: "Doctor not found" });
  }

  const { name, specialty, is_available, online_available } = req.body || {};
  const nextName = name !== undefined ? String(name).trim() : doc.name;
  const nextSpec = specialty !== undefined ? String(specialty).trim() : doc.specialty;
  const nextAvail = is_available !== undefined ? (is_available ? 1 : 0) : doc.is_available;
  const nextOnline = online_available !== undefined ? (online_available ? 1 : 0) : doc.online_available;

  db.prepare("UPDATE doctors SET name = ?, specialty = ?, is_available = ?, online_available = ? WHERE id = ?")
    .run(nextName, nextSpec, nextAvail, nextOnline, id);

  if (doc.user_id && name !== undefined) {
    db.prepare("UPDATE users SET name = ? WHERE id = ?").run(nextName, doc.user_id);
  }

  const updated = db.prepare("SELECT * FROM doctors WHERE id = ?").get(id);
  res.json({
    doctor: {
      ...updated,
      is_available: Boolean(updated.is_available),
      online_available: Boolean(updated.online_available)
    }
  });
});

module.exports = router;
