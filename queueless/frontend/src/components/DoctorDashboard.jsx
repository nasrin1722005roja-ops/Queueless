import React, { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { apiFetch, getStoredToken, setStoredToken } from "../api";
import ConsultationRoom from "./ConsultationRoom";
import { Stethoscope, Check, X, Video, MessageSquare, LogOut, History } from "lucide-react";

function ConsultStatusBadge({ status }) {
  if (status === "Requested") return <span className="badge badge-waiting">Requested</span>;
  if (status === "Accepted") return <span className="badge badge-priority">Accepted</span>;
  if (status === "In Progress") return <span className="badge badge-consult">In Progress</span>;
  if (status === "Completed") return <span className="badge badge-done">Completed</span>;
  return <span className="badge badge-unavail">{status}</span>;
}

export default function DoctorDashboard({ currentUser, onAuthChange }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const [consultations, setConsultations] = useState([]);
  const [selectedConsult, setSelectedConsult] = useState(null);
  const [onlineAvailable, setOnlineAvailable] = useState(Boolean(currentUser?.doctor?.online_available));

  const isDoctor = currentUser && currentUser.role === "doctor";

  async function loadConsultations() {
    if (!isDoctor) return;
    try {
      const res = await apiFetch("/api/consultations");
      setConsultations(res.consultations || []);
    } catch (_) {}
  }

  useEffect(() => {
    if (isDoctor) {
      setOnlineAvailable(Boolean(currentUser?.doctor?.online_available));
      loadConsultations();
    }
  }, [isDoctor]);

  useEffect(() => {
    if (!isDoctor) return;
    const socket = io("/", { auth: { token: getStoredToken() } });
    socket.on("consultation:updated", (updated) => {
      setConsultations((prev) => {
        const exists = prev.some((c) => c.id === updated.id);
        return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
      });
      setSelectedConsult((prev) => (prev && prev.id === updated.id ? updated : prev));
    });
    return () => socket.disconnect();
  }, [isDoctor]);

  async function handleLogin(e) {
    e.preventDefault();
    setLoginError("");
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password })
      });
      if (res.user.role !== "doctor") {
        setLoginError("This portal is for doctors only.");
        return;
      }
      setStoredToken(res.token);
      onAuthChange(res.user);
    } catch (err) {
      setLoginError(err.message);
    }
  }

  async function demoLogin(docEmail) {
    setLoginError("");
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: docEmail, password: "doctor123" })
      });
      setStoredToken(res.token);
      onAuthChange(res.user);
    } catch (err) {
      setLoginError(err.message);
    }
  }

  async function toggleOnline() {
    try {
      const res = await apiFetch("/api/consultations/doctors/me/availability", {
        method: "PATCH",
        body: JSON.stringify({ online_available: !onlineAvailable })
      });
      setOnlineAvailable(res.doctor.online_available);
    } catch (_) {}
  }

  async function updateConsultStatus(id, status) {
    try {
      const res = await apiFetch(`/api/consultations/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });
      setConsultations((prev) => prev.map((c) => (c.id === id ? res.consultation : c)));
    } catch (_) {}
  }

  if (!isDoctor) {
    return (
      <div className="card" style={{ maxWidth: 460, margin: "32px auto" }}>
        <div className="card-header">
          <div>
            <h2 className="card-title"><Stethoscope size={20} color="#0d9488" /> Doctor Consultation Login</h2>
            <p className="card-subtitle">Sign in to manage online consultation requests & video calls</p>
          </div>
        </div>

        <div className="flex-row" style={{ marginBottom: 14 }}>
          <button className="btn btn-blue btn-sm" onClick={() => demoLogin("ananya@queueless.local")}>
            Demo: Dr. Ananya
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => demoLogin("rohan@queueless.local")}>
            Demo: Dr. Rohan
          </button>
        </div>

        <form className="form-grid" onSubmit={handleLogin}>
          <div>
            <label>Doctor Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ananya@queueless.local" required />
          </div>
          <div>
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="doctor123" required />
          </div>
          {loginError && <div className="alert-banner alert-error">{loginError}</div>}
          <button type="submit" className="btn btn-primary">Sign In as Doctor</button>
        </form>
      </div>
    );
  }

  if (selectedConsult) {
    return (
      <ConsultationRoom
        consultation={selectedConsult}
        currentUser={currentUser}
        onBack={() => { setSelectedConsult(null); loadConsultations(); }}
        onStatusChange={(u) => setSelectedConsult(u)}
      />
    );
  }

  const active = consultations.filter((c) => !["Completed", "Rejected"].includes(c.status));
  const history = consultations.filter((c) => ["Completed", "Rejected"].includes(c.status));

  return (
    <div className="grid-12">
      <div className="col-12">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title"><Stethoscope size={20} color="#0d9488" /> {currentUser.name} – Doctor Dashboard</h2>
              <p className="card-subtitle">{currentUser.doctor?.specialty || "Medical Specialist"}</p>
            </div>
            <div className="flex-row">
              <span className={`badge ${onlineAvailable ? "badge-avail" : "badge-unavail"}`}>
                {onlineAvailable ? "Online for Consultations" : "Offline"}
              </span>
              <button className={`btn btn-sm ${onlineAvailable ? "btn-outline" : "btn-primary"}`} onClick={toggleOnline}>
                {onlineAvailable ? "Go Offline" : "Go Online"}
              </button>
              <button className="btn btn-outline btn-sm" onClick={() => { setStoredToken(""); onAuthChange(null); }}>
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Active Requests & Consultations */}
      <div className="col-12">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><Video size={18} color="#0284c7" /> Incoming Requests & Active Consultations ({active.length})</h3>
          </div>

          {active.length === 0 ? (
            <p className="text-muted">No pending or active consultation requests right now.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Symptoms & Notes</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {active.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.patient_name}</strong>
                        <div className="text-muted">{c.patient_phone || c.patient_email}</div>
                      </td>
                      <td>
                        <div>{c.symptoms}</div>
                        {c.notes && <div className="text-muted">Notes: {c.notes}</div>}
                      </td>
                      <td><ConsultStatusBadge status={c.status} /></td>
                      <td>
                        <div className="flex-row">
                          {c.status === "Requested" && (
                            <>
                              <button className="btn btn-primary btn-sm" onClick={() => updateConsultStatus(c.id, "Accepted")}>
                                <Check size={14} /> Accept
                              </button>
                              <button className="btn btn-danger btn-sm" onClick={() => updateConsultStatus(c.id, "Rejected")}>
                                <X size={14} /> Reject
                              </button>
                            </>
                          )}
                          {c.status === "Accepted" && (
                            <button className="btn btn-primary btn-sm" onClick={() => updateConsultStatus(c.id, "In Progress")}>
                              Start Consultation
                            </button>
                          )}
                          {["Accepted", "In Progress"].includes(c.status) && (
                            <button className="btn btn-blue btn-sm" onClick={() => setSelectedConsult(c)}>
                              <MessageSquare size={14} /> Chat & Video
                            </button>
                          )}
                          {c.status === "In Progress" && (
                            <button className="btn btn-outline btn-sm" onClick={() => updateConsultStatus(c.id, "Completed")}>
                              End & Complete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* History */}
      <div className="col-12">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title"><History size={18} color="#0d9488" /> Past Consultations ({history.length})</h3>
          </div>
          {history.length === 0 ? (
            <p className="text-muted">No completed consultations yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Symptoms</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.patient_name}</strong></td>
                      <td>{c.symptoms}</td>
                      <td><ConsultStatusBadge status={c.status} /></td>
                      <td>
                        <button className="btn btn-outline btn-sm" onClick={() => setSelectedConsult(c)}>
                          View Transcript & Docs
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
