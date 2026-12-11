const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const bcrypt = require("bcryptjs");

const DB_PATH = process.env.QUEUELESS_DB_PATH || path.join(__dirname, "..", "queueless.db");
const db = new DatabaseSync(DB_PATH);

db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA journal_mode = WAL;");

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('patient', 'doctor', 'admin')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL DEFAULT 'General Medicine',
      is_available INTEGER NOT NULL DEFAULT 1,
      online_available INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      age INTEGER NOT NULL,
      phone TEXT NOT NULL,
      issue_type TEXT NOT NULL,
      issue_description TEXT DEFAULT '',
      duration_minutes INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id),
      status TEXT NOT NULL DEFAULT 'Waiting' CHECK(status IN ('Waiting', 'In Consultation', 'Completed')),
      is_priority INTEGER NOT NULL DEFAULT 0,
      queue_position INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      consultation_started_at INTEGER,
      completed_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS consultations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      doctor_id INTEGER NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
      symptoms TEXT NOT NULL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Requested' CHECK(status IN ('Requested', 'Accepted', 'In Progress', 'Completed', 'Rejected')),
      created_at INTEGER NOT NULL,
      accepted_at INTEGER,
      started_at INTEGER,
      completed_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS consultation_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      consultation_id INTEGER NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
      sender_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_role TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS consultation_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      consultation_id INTEGER NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
      uploaded_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  seedIfEmpty();
}

function seedIfEmpty() {
  const userCount = db.prepare("SELECT COUNT(*) AS cnt FROM users").get().cnt;
  if (userCount > 0) return;

  const now = Date.now();
  const adminHash = bcrypt.hashSync("admin123", 10);
  const docHash = bcrypt.hashSync("doctor123", 10);
  const patHash = bcrypt.hashSync("patient123", 10);

  const insertUser = db.prepare(
    "INSERT INTO users (name, email, phone, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  const insertDoctor = db.prepare(
    "INSERT INTO doctors (user_id, name, specialty, is_available, online_available, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );

  // Admin
  insertUser.run("Hospital Admin", "admin@queueless.local", "9000000000", adminHash, "admin", now);

  // Doctors
  const uDoc1 = insertUser.run("Dr. Ananya Mehta", "ananya@queueless.local", "9800000001", docHash, "doctor", now).lastInsertRowid;
  const uDoc2 = insertUser.run("Dr. Rohan Verma", "rohan@queueless.local", "9800000002", docHash, "doctor", now).lastInsertRowid;
  const uDoc3 = insertUser.run("Dr. Priya Nair", "priya@queueless.local", "9800000003", docHash, "doctor", now).lastInsertRowid;

  insertDoctor.run(uDoc1, "Dr. Ananya Mehta", "General Medicine", 1, 1, now);
  insertDoctor.run(uDoc2, "Dr. Rohan Verma", "Orthopedics & Trauma", 1, 1, now);
  insertDoctor.run(uDoc3, "Dr. Priya Nair", "Internal Medicine", 1, 0, now);
}

initDb();

module.exports = db;
