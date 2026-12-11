const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const db = require("../db");
const { requireAuth, requireRole } = require("../middleware/auth");

const router = express.Router();

const UPLOAD_DIR = path.join(__dirname, "..", "..", "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_EXTS = new Set([".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt"]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const safeExt = ALLOWED_EXTS.has(ext) ? ext : ".bin";
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      return cb(new Error("Only PDF, PNG, JPG, JPEG, WEBP, and TXT files up to 5MB are allowed"));
    }
    cb(null, true);
  }
});

function canAccessConsultation(user, consultation) {
  if (!user || !consultation) return false;
  if (user.role === "admin") return true;
  if (user.role === "patient") return consultation.patient_user_id === user.id;
  if (user.role === "doctor") return consultation.doctor_id === user.doctorId;
  return false;
}

function formatConsultationRow(row) {
  return {
    ...row,
    doctor_online: Boolean(row.doctor_online)
  };
}

function getEnrichedConsultationById(id) {
  const row = db.prepare(`
    SELECT
      c.*,
      u.name AS patient_name,
      u.email AS patient_email,
      u.phone AS patient_phone,
      d.name AS doctor_name,
      d.specialty AS doctor_specialty,
      d.online_available AS doctor_online
    FROM consultations c
    JOIN users u ON u.id = c.patient_user_id
    JOIN doctors d ON d.id = c.doctor_id
    WHERE c.id = ?
  `).get(id);
  return row ? formatConsultationRow(row) : null;
}

// Public / authenticated list of doctors for online consultation
router.get("/doctors", (req, res) => {
  const rows = db.prepare(`
    SELECT id, user_id, name, specialty, is_available, online_available, created_at
    FROM doctors
    ORDER BY online_available DESC, id ASC
  `).all();

  res.json({
    doctors: rows.map((d) => ({
      ...d,
      is_available: Boolean(d.is_available),
      online_available: Boolean(d.online_available)
    }))
  });
});

// Doctor toggles online/offline availability
router.patch("/doctors/me/availability", requireAuth, requireRole("doctor"), (req, res) => {
  if (!req.user.doctorId) {
    return res.status(404).json({ error: "Doctor profile not linked to this account" });
  }
  const { online_available } = req.body || {};
  const current = db.prepare("SELECT * FROM doctors WHERE id = ?").get(req.user.doctorId);
  if (!current) {
    return res.status(404).json({ error: "Doctor profile not found" });
  }

  const nextVal = online_available !== undefined ? (online_available ? 1 : 0) : (current.online_available ? 0 : 1);
  db.prepare("UPDATE doctors SET online_available = ? WHERE id = ?").run(nextVal, req.user.doctorId);

  const updated = db.prepare("SELECT * FROM doctors WHERE id = ?").get(req.user.doctorId);
  const formatted = {
    ...updated,
    is_available: Boolean(updated.is_available),
    online_available: Boolean(updated.online_available)
  };

  const io = req.app.get("io");
  if (io) {
    io.emit("doctor:status-changed", formatted);
  }

  res.json({ doctor: formatted });
});

// List consultations scoped by role
router.get("/", requireAuth, (req, res) => {
  let query = `
    SELECT
      c.*,
      u.name AS patient_name,
      u.email AS patient_email,
      u.phone AS patient_phone,
      d.name AS doctor_name,
      d.specialty AS doctor_specialty,
      d.online_available AS doctor_online
    FROM consultations c
    JOIN users u ON u.id = c.patient_user_id
    JOIN doctors d ON d.id = c.doctor_id
  `;
  const params = [];

  if (req.user.role === "patient") {
    query += " WHERE c.patient_user_id = ?";
    params.push(req.user.id);
  } else if (req.user.role === "doctor") {
    if (!req.user.doctorId) return res.json({ consultations: [] });
    query += " WHERE c.doctor_id = ?";
    params.push(req.user.doctorId);
  }

  query += " ORDER BY c.created_at DESC";
  const rows = db.prepare(query).all(...params).map(formatConsultationRow);
  res.json({ consultations: rows });
});

// Patient requests an online consultation
router.post("/", requireAuth, requireRole("patient"), (req, res) => {
  const { doctor_id, symptoms, notes } = req.body || {};
  const docId = Number(doctor_id);
  if (!docId) {
    return res.status(400).json({ error: "Please select a doctor" });
  }
  if (!symptoms || !String(symptoms).trim()) {
    return res.status(400).json({ error: "Please describe your symptoms" });
  }

  const doc = db.prepare("SELECT * FROM doctors WHERE id = ?").get(docId);
  if (!doc) {
    return res.status(404).json({ error: "Doctor not found" });
  }
  if (!doc.online_available) {
    return res.status(400).json({ error: `${doc.name} is currently offline for online consultations` });
  }

  const info = db
    .prepare(`
      INSERT INTO consultations (patient_user_id, doctor_id, symptoms, notes, status, created_at)
      VALUES (?, ?, ?, ?, 'Requested', ?)
    `)
    .run(req.user.id, docId, String(symptoms).trim(), String(notes || "").trim(), Date.now());

  const consultation = getEnrichedConsultationById(Number(info.lastInsertRowid));

  const io = req.app.get("io");
  if (io) {
    io.to(`doctor:${docId}`).emit("consultation:updated", consultation);
    io.to("admin").emit("consultation:updated", consultation);
  }

  res.status(201).json({ consultation });
});

// Get single consultation detail
router.get("/:id", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const consultation = getEnrichedConsultationById(id);
  if (!consultation) {
    return res.status(404).json({ error: "Consultation not found" });
  }
  if (!canAccessConsultation(req.user, consultation)) {
    return res.status(403).json({ error: "Access denied" });
  }
  res.json({ consultation });
});

// Update consultation status
router.patch("/:id/status", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const { status } = req.body || {};
  const consultation = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
  if (!consultation) {
    return res.status(404).json({ error: "Consultation not found" });
  }
  if (!canAccessConsultation(req.user, consultation)) {
    return res.status(403).json({ error: "Access denied" });
  }

  const allowedStatuses = ["Requested", "Accepted", "In Progress", "Completed", "Rejected"];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ error: "Invalid consultation status" });
  }

  if (req.user.role === "patient") {
    if (!(consultation.status === "Requested" && status === "Rejected")) {
      return res.status(403).json({ error: "Patients can only cancel a pending request" });
    }
  }

  const now = Date.now();
  let acceptedAt = consultation.accepted_at;
  let startedAt = consultation.started_at;
  let completedAt = consultation.completed_at;

  if (status === "Accepted" && !acceptedAt) acceptedAt = now;
  if (status === "In Progress") {
    if (!acceptedAt) acceptedAt = now;
    if (!startedAt) startedAt = now;
  }
  if (status === "Completed") {
    if (!startedAt) startedAt = now;
    completedAt = now;
  }

  db.prepare(`
    UPDATE consultations
    SET status = ?, accepted_at = ?, started_at = ?, completed_at = ?
    WHERE id = ?
  `).run(status, acceptedAt, startedAt, completedAt, id);

  const updated = getEnrichedConsultationById(id);
  const io = req.app.get("io");
  if (io) {
    io.to(`consultation:${id}`).emit("consultation:updated", updated);
    io.to(`user:${updated.patient_user_id}`).emit("consultation:updated", updated);
    io.to(`doctor:${updated.doctor_id}`).emit("consultation:updated", updated);
    io.to("admin").emit("consultation:updated", updated);
  }

  res.json({ consultation: updated });
});

// Messages
router.get("/:id/messages", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const consultation = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
  if (!consultation) return res.status(404).json({ error: "Consultation not found" });
  if (!canAccessConsultation(req.user, consultation)) return res.status(403).json({ error: "Access denied" });

  const messages = db
    .prepare("SELECT * FROM consultation_messages WHERE consultation_id = ? ORDER BY created_at ASC, id ASC")
    .all(id);
  res.json({ messages });
});

router.post("/:id/messages", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const { message } = req.body || {};
  if (!message || !String(message).trim()) {
    return res.status(400).json({ error: "Message cannot be empty" });
  }

  const consultation = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
  if (!consultation) return res.status(404).json({ error: "Consultation not found" });
  if (!canAccessConsultation(req.user, consultation)) return res.status(403).json({ error: "Access denied" });

  const info = db
    .prepare(`
      INSERT INTO consultation_messages (consultation_id, sender_user_id, sender_role, sender_name, message, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(id, req.user.id, req.user.role, req.user.name, String(message).trim(), Date.now());

  const saved = db.prepare("SELECT * FROM consultation_messages WHERE id = ?").get(info.lastInsertRowid);
  const io = req.app.get("io");
  if (io) {
    io.to(`consultation:${id}`).emit("consultation:message", saved);
  }

  res.status(201).json({ message: saved });
});

// Documents
router.get("/:id/documents", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const consultation = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
  if (!consultation) return res.status(404).json({ error: "Consultation not found" });
  if (!canAccessConsultation(req.user, consultation)) return res.status(403).json({ error: "Access denied" });

  const documents = db
    .prepare("SELECT id, consultation_id, uploaded_by_user_id, original_name, mime_type, size_bytes, created_at FROM consultation_documents WHERE consultation_id = ? ORDER BY created_at DESC")
    .all(id);
  res.json({ documents });
});

router.post("/:id/documents", requireAuth, upload.single("document"), (req, res) => {
  const id = Number(req.params.id);
  const consultation = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
  if (!consultation) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(404).json({ error: "Consultation not found" });
  }
  if (!canAccessConsultation(req.user, consultation)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(403).json({ error: "Access denied" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const info = db
    .prepare(`
      INSERT INTO consultation_documents (consultation_id, uploaded_by_user_id, original_name, stored_name, mime_type, size_bytes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      req.user.id,
      req.file.originalname,
      req.file.filename,
      req.file.mimetype || "application/octet-stream",
      req.file.size,
      Date.now()
    );

  const doc = db
    .prepare("SELECT id, consultation_id, uploaded_by_user_id, original_name, mime_type, size_bytes, created_at FROM consultation_documents WHERE id = ?")
    .get(info.lastInsertRowid);

  const io = req.app.get("io");
  if (io) {
    io.to(`consultation:${id}`).emit("consultation:document", doc);
  }

  res.status(201).json({ document: doc });
});

router.get("/:id/documents/:docId/download", requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const docId = Number(req.params.docId);
  const consultation = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
  if (!consultation) return res.status(404).json({ error: "Consultation not found" });
  if (!canAccessConsultation(req.user, consultation)) return res.status(403).json({ error: "Access denied" });

  const doc = db.prepare("SELECT * FROM consultation_documents WHERE id = ? AND consultation_id = ?").get(docId, id);
  if (!doc) return res.status(404).json({ error: "Document not found" });

  const filePath = path.join(UPLOAD_DIR, doc.stored_name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: "File missing on server" });

  res.download(filePath, doc.original_name);
});

module.exports = router;
