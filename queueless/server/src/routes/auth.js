const express = require("express");
const bcrypt = require("bcryptjs");
const db = require("../db");
const { signToken, requireAuth } = require("../middleware/auth");

const router = express.Router();

const ADMIN_DEMO_PIN = process.env.ADMIN_PIN || "1234";

function buildUserPayload(userRow) {
  let doctorId = null;
  let doctor = null;
  if (userRow.role === "doctor") {
    const doc = db.prepare("SELECT * FROM doctors WHERE user_id = ?").get(userRow.id);
    if (doc) {
      doctorId = doc.id;
      doctor = {
        ...doc,
        is_available: Boolean(doc.is_available),
        online_available: Boolean(doc.online_available)
      };
    }
  }
  return {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    phone: userRow.phone,
    role: userRow.role,
    doctorId,
    doctor
  };
}

router.post("/register", (req, res) => {
  const { name, email, phone, password } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Name is required" });
  }
  if (!email || !String(email).includes("@")) {
    return res.status(400).json({ error: "Valid email is required" });
  }
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: "An account with this email already exists" });
  }

  const hash = bcrypt.hashSync(String(password), 10);
  const info = db
    .prepare("INSERT INTO users (name, email, phone, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'patient', ?)")
    .run(String(name).trim(), normalizedEmail, String(phone || "").trim(), hash, Date.now());

  const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid);
  const payload = buildUserPayload(userRow);
  const token = signToken(payload);

  res.status(201).json({ token, user: payload });
});

router.post("/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const userRow = db.prepare("SELECT * FROM users WHERE email = ?").get(normalizedEmail);
  if (!userRow || !bcrypt.compareSync(String(password), userRow.password_hash)) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const payload = buildUserPayload(userRow);
  const token = signToken(payload);
  res.json({ token, user: payload });
});

router.post("/admin-pin", (req, res) => {
  const { pin } = req.body || {};
  if (String(pin || "").trim() !== ADMIN_DEMO_PIN) {
    return res.status(401).json({ error: "Invalid admin PIN" });
  }

  const adminRow = db.prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1").get();
  if (!adminRow) {
    return res.status(500).json({ error: "Admin account not configured" });
  }

  const payload = buildUserPayload(adminRow);
  const token = signToken(payload);
  res.json({ token, user: payload });
});

router.get("/me", requireAuth, (req, res) => {
  const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  if (!userRow) {
    return res.status(404).json({ error: "User not found" });
  }
  res.json({ user: buildUserPayload(userRow) });
});

module.exports = router;
