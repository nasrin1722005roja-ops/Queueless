const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");

const tempDb = path.join(os.tmpdir(), `queueless-test-${Date.now()}.db`);
process.env.QUEUELESS_DB_PATH = tempDb;

const app = require("../src/app");
const { initSocket } = require("../src/socket");

let server;
let baseUrl;

test.before(async () => {
  server = http.createServer(app);
  const io = initSocket(server);
  app.set("io", io);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const suffix of ["", "-wal", "-shm"]) {
    try { fs.unlinkSync(tempDb + suffix); } catch (_) {}
  }
});

async function req(urlPath, options = {}) {
  const res = await fetch(baseUrl + urlPath, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test("Queue registration, lookup, and admin status transitions work end-to-end", async () => {
  const reg = await req("/api/patients", {
    method: "POST",
    body: JSON.stringify({ name: "Test Patient", age: 30, phone: "9998887776", issue_type: "Fever" })
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.patient.token.startsWith("Q-"));

  const tok = await req(`/api/tokens/${reg.data.patient.token}`);
  assert.equal(tok.status, 200);
  assert.equal(tok.data.patient.name, "Test Patient");

  // Admin PIN login
  const adminLogin = await req("/api/auth/admin-pin", {
    method: "POST",
    body: JSON.stringify({ pin: "1234" })
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const startRes = await req(`/api/patients/${reg.data.patient.id}/status`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status: "In Consultation" })
  });
  assert.equal(startRes.status, 200);
  assert.equal(startRes.data.patient.status, "In Consultation");
});

test("Online consultation flow enforces role-based privacy and status transitions", async () => {
  const patLogin = await req("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: "Test Pat 1", email: "pat1@test.local", phone: "9876543210", password: "password123" })
  });
  assert.equal(patLogin.status, 201);
  const patToken = patLogin.data.token;

  const otherPatLogin = await req("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: "Test Pat 2", email: "pat2@test.local", phone: "9822233344", password: "password123" })
  });
  assert.equal(otherPatLogin.status, 201);
  const otherPatToken = otherPatLogin.data.token;

  const docLogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "ananya@queueless.local", password: "doctor123" })
  });
  assert.equal(docLogin.status, 200);
  const docToken = docLogin.data.token;

  // Request consultation with online Dr. Ananya (id: 1)
  const created = await req("/api/consultations", {
    method: "POST",
    headers: { Authorization: `Bearer ${patToken}` },
    body: JSON.stringify({ doctor_id: 1, symptoms: "Persistent cough" })
  });
  assert.equal(created.status, 201);
  const cid = created.data.consultation.id;
  assert.equal(created.data.consultation.status, "Requested");

  // Other patient cannot access this consultation
  const forbidden = await req(`/api/consultations/${cid}`, {
    headers: { Authorization: `Bearer ${otherPatToken}` }
  });
  assert.equal(forbidden.status, 403);

  // Doctor accepts and sends a message
  const accepted = await req(`/api/consultations/${cid}/status`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${docToken}` },
    body: JSON.stringify({ status: "Accepted" })
  });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.data.consultation.status, "Accepted");

  const msgRes = await req(`/api/consultations/${cid}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${docToken}` },
    body: JSON.stringify({ message: "Please join the video call when ready." })
  });
  assert.equal(msgRes.status, 201);
  assert.equal(msgRes.data.message.message, "Please join the video call when ready.");
});
