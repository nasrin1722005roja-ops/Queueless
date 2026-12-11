import React, { useEffect, useState } from "react";
import { apiFetch, setStoredToken } from "../api";
import { ShieldCheck, Users, Video, LogOut, ArrowUp, ArrowDown, Trash2, Star } from "lucide-react";

function StatusBadge({ status }) {
  if (status === "Waiting") return <span className="badge badge-waiting">Waiting</span>;
  if (status === "In Consultation") return <span className="badge badge-consult">In Consultation</span>;
  if (status === "Completed") return <span className="badge badge-done">Completed</span>;
  if (status === "Requested") return <span className="badge badge-waiting">Requested</span>;
  if (status === "Accepted") return <span className="badge badge-priority">Accepted</span>;
  if (status === "In Progress") return <span className="badge badge-consult">In Progress</span>;
  return <span className="badge badge-unavail">{status}</span>;
}

export default function AdminDashboard({ currentUser, onAuthChange }) {
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [adminTab, setAdminTab] = useState("queue"); // 'queue' | 'online'

  const [doctors, setDoctors] = useState([]);
  const [queue, setQueue] = useState([]);
  const [consultations, setConsultations] = useState([]);

  const [docFilter, setDocFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");

  // Walk-in patient
  const [walkIn, setWalkIn] = useState({ name: "", age: "", phone: "", issue_type: "Fever" });
  // Add Doctor
  const [newDoc, setNewDoc] = useState({ name: "", specialty: "", email: "", password: "", online_available: true });
  const [docMsg, setDocMsg] = useState("");

  const isAdmin = currentUser && currentUser.role === "admin";

  async function refreshAdminData() {
    if (!isAdmin) return;
    try {
      const [docRes, queueRes, consultRes] = await Promise.all([
        apiFetch("/api/doctors"),
        apiFetch("/api/queue"),
        apiFetch("/api/consultations")
      ]);
      setDoctors(docRes.doctors || []);
      setQueue(queueRes.patients || []);
      setConsultations(consultRes.consultations || []);
    } catch (_) {}
  }

  useEffect(() => {
    if (!isAdmin) return;
    refreshAdminData();
    const id = setInterval(refreshAdminData, 5000);
    return () => clearInterval(id);
  }, [isAdmin]);

  async function handlePinLogin(e) {
    e.preventDefault();
    setPinError("");
    try {
      const res = await apiFetch("/api/auth/admin-pin", {
        method: "POST",
        body: JSON.stringify({ pin })
      });
      setStoredToken(res.token);
      setPin("");
      onAuthChange(res.user);
    } catch (err) {
      setPinError(err.message);
    }
  }

  async function handleWalkIn(e) {
    e.preventDefault();
    try {
      await apiFetch("/api/patients", {
        method: "POST",
        body: JSON.stringify({ ...walkIn, age: Number(walkIn.age), issue_description: "Walk-in registration" })
      });
      setWalkIn({ name: "", age: "", phone: "", issue_type: "Fever" });
      await refreshAdminData();
    } catch (_) {}
  }

  async function handleAddDoctor(e) {
    e.preventDefault();
    setDocMsg("");
    try {
      await apiFetch("/api/doctors", {
        method: "POST",
        body: JSON.stringify(newDoc)
      });
      setNewDoc({ name: "", specialty: "", email: "", password: "", online_available: true });
      setDocMsg("Doctor account created.");
      await refreshAdminData();
    } catch (err) {
      setDocMsg(err.message);
    }
  }

  async function toggleDocFlag(doc, field) {
    await apiFetch(`/api/doctors/${doc.id}`, {
      method: "PATCH",
      body: JSON.stringify({ [field]: !doc[field] })
    });
    await refreshAdminData();
  }

  async function updatePatientStatus(id, status) {
    await apiFetch(`/api/patients/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
    await refreshAdminData();
  }

  async function togglePriority(id) {
    await apiFetch(`/api/patients/${id}/prioritize`, { method: "PATCH" });
    await refreshAdminData();
  }

  async function reorderPatient(id, direction) {
    await apiFetch(`/api/patients/${id}/reorder`, { method: "PATCH", body: JSON.stringify({ direction }) });
    await refreshAdminData();
  }

  async function reassignPatient(id, doctorId) {
    await apiFetch(`/api/patients/${id}/reassign`, { method: "PATCH", body: JSON.stringify({ doctor_id: Number(doctorId) }) });
    await refreshAdminData();
  }

  async function removePatient(id) {
    await apiFetch(`/api/patients/${id}`, { method: "DELETE" });
    await refreshAdminData();
  }

  if (!isAdmin) {
    return (
      <div className="card" style={{ maxWidth: 400, margin: "40px auto", textAlign: "center" }}>
        <div className="brand-icon" style={{ margin: "0 auto 12px" }}>Q+</div>
        <h2>Admin Dashboard Login</h2>
        <p className="text-muted mt-2">Enter staff passcode to manage queues, doctors, and online consultations.</p>
        <div className="mt-2"><span className="badge badge-waiting">Demo PIN: 1234</span></div>
        <form onSubmit={handlePinLogin} className="form-grid mt-4">
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Enter PIN (1234)"
            style={{ textAlign: "center", fontSize: "1.1rem", letterSpacing: "0.2em" }}
            required
          />
          {pinError && <div className="alert-banner alert-error">{pinError}</div>}
          <button type="submit" className="btn btn-primary">
            <ShieldCheck size={16} /> Unlock Admin Dashboard
          </button>
        </form>
      </div>
    );
  }

  const waitingCount = queue.filter((p) => p.status === "Waiting").length;
  const consultCount = queue.filter((p) => p.status === "In Consultation").length;
  const onlineDocsCount = doctors.filter((d) => d.doctor.online_available).length;
  const activeOnlineConsults = consultations.filter((c) => !["Completed", "Rejected"].includes(c.status)).length;

  const filteredQueue = queue
    .filter((p) => docFilter === "all" || p.doctor_id === Number(docFilter))
    .filter((p) => {
      if (statusFilter === "all") return true;
      if (statusFilter === "active") return p.status !== "Completed";
      return p.status === statusFilter;
    });

  return (
    <div>
      <div className="flex-row" style={{ justifyContent: "space-between", marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: "1.25rem", fontWeight: 800 }}>Hospital Operations & Consultation Monitor</h2>
          <p className="text-muted">Manage physical queues, doctor accounts, and online consultations</p>
        </div>
        <div className="flex-row">
          <div className="tab-group">
            <button className={`tab-btn ${adminTab === "queue" ? "active" : ""}`} onClick={() => setAdminTab("queue")}>
              <Users size={14} /> Queue Operations
            </button>
            <button className={`tab-btn ${adminTab === "online" ? "active" : ""}`} onClick={() => setAdminTab("online")}>
              <Video size={14} /> Online Consultations & Doctors
            </button>
          </div>
          <button className="btn btn-outline btn-sm" onClick={() => { setStoredToken(""); onAuthChange(null); }}>
            <LogOut size={14} /> Lock Admin
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card"><div className="num">{waitingCount}</div><div className="lbl">Queue Waiting</div></div>
        <div className="kpi-card"><div className="num">{consultCount}</div><div className="lbl">In Consultation (Queue)</div></div>
        <div className="kpi-card"><div className="num">{onlineDocsCount} / {doctors.length}</div><div className="lbl">Doctors Online</div></div>
        <div className="kpi-card"><div className="num">{activeOnlineConsults}</div><div className="lbl">Active Online Consults</div></div>
      </div>

      {adminTab === "queue" ? (
        <div className="grid-12">
          {/* Physical Queue Doctors */}
          <div className="col-4">
            <div className="card">
              <div className="card-header"><h3 className="card-title">Physical Queue Doctors</h3></div>
              <div className="form-grid">
                {doctors.map((d) => (
                  <div key={d.doctor.id} className={`doctor-card ${d.doctor.is_available ? "" : "unavail"}`}>
                    <div className="flex-row" style={{ justifyContent: "space-between" }}>
                      <div>
                        <strong>{d.doctor.name}</strong>
                        <div className="text-muted">{d.doctor.specialty} &bull; {d.waitingCount} waiting</div>
                      </div>
                      <button
                        className={`btn btn-sm ${d.doctor.is_available ? "btn-outline" : "btn-primary"}`}
                        onClick={() => toggleDocFlag(d.doctor, "is_available")}
                      >
                        {d.doctor.is_available ? "Set Unavailable" : "Set Available"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Queue Control Center */}
          <div className="col-8">
            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Queue Control Center</h3>
                <div className="flex-row">
                  <select value={docFilter} onChange={(e) => setDocFilter(e.target.value)} style={{ width: "auto" }}>
                    <option value="all">All Doctors</option>
                    {doctors.map((d) => <option key={d.doctor.id} value={d.doctor.id}>{d.doctor.name}</option>)}
                  </select>
                  <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: "auto" }}>
                    <option value="active">Active</option>
                    <option value="all">All Statuses</option>
                    <option value="Waiting">Waiting</option>
                    <option value="In Consultation">In Consultation</option>
                    <option value="Completed">Completed</option>
                  </select>
                </div>
              </div>

              <form onSubmit={handleWalkIn} className="flex-row" style={{ background: "var(--bg)", padding: 10, borderRadius: 10, marginBottom: 14, border: "1px solid var(--border)" }}>
                <input placeholder="Walk-in Name" value={walkIn.name} onChange={(e) => setWalkIn({ ...walkIn, name: e.target.value })} style={{ flex: 1, minWidth: 120 }} required />
                <input type="number" min="0" max="120" placeholder="Age" value={walkIn.age} onChange={(e) => setWalkIn({ ...walkIn, age: e.target.value })} style={{ width: 72 }} required />
                <input placeholder="Phone" value={walkIn.phone} onChange={(e) => setWalkIn({ ...walkIn, phone: e.target.value })} style={{ width: 120 }} required />
                <select value={walkIn.issue_type} onChange={(e) => setWalkIn({ ...walkIn, issue_type: e.target.value })} style={{ width: 140 }}>
                  <option value="Fever">Fever (8m)</option>
                  <option value="Headache">Headache (10m)</option>
                  <option value="Fracture">Fracture (45m)</option>
                  <option value="Minor Injury">Minor Injury (15m)</option>
                  <option value="General Checkup">General Checkup (10m)</option>
                  <option value="Other">Other (15m)</option>
                </select>
                <button type="submit" className="btn btn-primary btn-sm">+ Walk-In</button>
              </form>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Token & Patient</th>
                      <th>Issue</th>
                      <th>Doctor</th>
                      <th>Status & Wait</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredQueue.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div>
                            <strong>{p.token}</strong> – {p.name}
                            {p.is_priority && <span className="badge badge-priority" style={{ marginLeft: 5 }}>Priority</span>}
                          </div>
                          <div className="text-muted">Age {p.age} &bull; {p.phone}</div>
                        </td>
                        <td>{p.issue_type} ({p.duration_minutes}m)</td>
                        <td>
                          <select
                            value={p.doctor_id}
                            disabled={p.status === "Completed"}
                            onChange={(e) => reassignPatient(p.id, e.target.value)}
                            style={{ padding: "4px 8px", fontSize: "0.78rem", width: "auto" }}
                          >
                            {doctors.map((d) => <option key={d.doctor.id} value={d.doctor.id}>{d.doctor.name}</option>)}
                          </select>
                        </td>
                        <td>
                          <StatusBadge status={p.status} />
                          <div className="text-muted mt-2">
                            {p.status === "Completed"
                              ? "Done"
                              : p.status === "In Consultation"
                              ? `~${p.remaining_minutes}m left`
                              : `${p.estimated_wait_minutes}m (${p.patients_ahead} ahead)`}
                          </div>
                        </td>
                        <td>
                          <div className="flex-row">
                            {p.status === "Waiting" && (
                              <button className="btn btn-primary btn-sm" onClick={() => updatePatientStatus(p.id, "In Consultation")}>Start</button>
                            )}
                            {p.status === "In Consultation" && (
                              <button className="btn btn-blue btn-sm" onClick={() => updatePatientStatus(p.id, "Completed")}>Complete</button>
                            )}
                            {p.status === "Completed" && (
                              <button className="btn btn-outline btn-sm" onClick={() => updatePatientStatus(p.id, "Waiting")}>Re-queue</button>
                            )}
                            {p.status === "Waiting" && (
                              <>
                                <button className="btn btn-outline btn-sm" onClick={() => togglePriority(p.id)} title="Prioritize">
                                  <Star size={13} />
                                </button>
                                <button className="btn btn-outline btn-sm" onClick={() => reorderPatient(p.id, -1)} title="Move Up">
                                  <ArrowUp size={13} />
                                </button>
                                <button className="btn btn-outline btn-sm" onClick={() => reorderPatient(p.id, 1)} title="Move Down">
                                  <ArrowDown size={13} />
                                </button>
                              </>
                            )}
                            <button className="btn btn-danger btn-sm" onClick={() => removePatient(p.id)} title="Remove">
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid-12">
          {/* Doctor Account Management */}
          <div className="col-5">
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Manage Doctor Accounts</h3>
                  <p className="card-subtitle">Create doctor logins & monitor online availability</p>
                </div>
              </div>

              <form onSubmit={handleAddDoctor} className="form-grid" style={{ marginBottom: 16 }}>
                <input placeholder="Doctor Name (e.g., Dr. Kavita Rao)" value={newDoc.name} onChange={(e) => setNewDoc({ ...newDoc, name: e.target.value })} required />
                <input placeholder="Specialization (e.g., Cardiology)" value={newDoc.specialty} onChange={(e) => setNewDoc({ ...newDoc, specialty: e.target.value })} required />
                <div className="form-row-2">
                  <input type="email" placeholder="Login Email (optional)" value={newDoc.email} onChange={(e) => setNewDoc({ ...newDoc, email: e.target.value })} />
                  <input type="password" placeholder="Password (min 6 chars)" value={newDoc.password} onChange={(e) => setNewDoc({ ...newDoc, password: e.target.value })} />
                </div>
                {docMsg && <div className="text-muted">{docMsg}</div>}
                <button type="submit" className="btn btn-primary btn-sm">+ Create Doctor Account</button>
              </form>

              <div className="form-grid">
                {doctors.map((d) => (
                  <div key={d.doctor.id} className="doctor-card">
                    <div className="flex-row" style={{ justifyContent: "space-between" }}>
                      <div>
                        <strong>{d.doctor.name}</strong>
                        <div className="text-muted">{d.doctor.specialty}</div>
                      </div>
                      <button
                        className={`btn btn-sm ${d.doctor.online_available ? "btn-primary" : "btn-outline"}`}
                        onClick={() => toggleDocFlag(d.doctor, "online_available")}
                      >
                        {d.doctor.online_available ? "Online" : "Offline"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* All Online Consultations & History */}
          <div className="col-7">
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Online Consultation Requests & History</h3>
                  <p className="card-subtitle">System-wide monitoring across all doctors and patients</p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Patient</th>
                      <th>Doctor</th>
                      <th>Symptoms</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consultations.length === 0 ? (
                      <tr><td colSpan={5} className="text-muted" style={{ textAlign: "center", padding: 20 }}>No consultations recorded.</td></tr>
                    ) : (
                      consultations.map((c) => (
                        <tr key={c.id}>
                          <td>#{c.id}</td>
                          <td><strong>{c.patient_name}</strong></td>
                          <td>{c.doctor_name}</td>
                          <td>{c.symptoms}</td>
                          <td><StatusBadge status={c.status} /></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
