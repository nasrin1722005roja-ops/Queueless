import React, { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { apiFetch, getStoredToken, setStoredToken } from "../api";
import ConsultationRoom from "./ConsultationRoom";
import { Video, MessageSquare, Stethoscope, LogOut, History, Send } from "lucide-react";

function ConsultStatusBadge({ status }) {
  if (status === "Requested") return <span className="badge badge-waiting">Requested</span>;
  if (status === "Accepted") return <span className="badge badge-priority">Accepted</span>;
  if (status === "In Progress") return <span className="badge badge-consult">In Progress</span>;
  if (status === "Completed") return <span className="badge badge-done">Completed</span>;
  return <span className="badge badge-unavail">{status}</span>;
}

export default function PatientConsultationPortal({ currentUser, onAuthChange }) {
  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", phone: "", password: "" });
  const [authError, setAuthError] = useState("");

  const [doctors, setDoctors] = useState([]);
  const [consultations, setConsultations] = useState([]);
  const [selectedConsult, setSelectedConsult] = useState(null);

  const [reqForm, setReqForm] = useState({ doctor_id: "", symptoms: "", notes: "" });
  const [reqFile, setReqFile] = useState(null);
  const [reqError, setReqError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const isPatient = currentUser && currentUser.role === "patient";

  async function loadDoctors() {
    try {
      const res = await apiFetch("/api/consultations/doctors");
      setDoctors(res.doctors || []);
    } catch (_) {}
  }

  async function loadConsultations() {
    if (!isPatient) return;
    try {
      const res = await apiFetch("/api/consultations");
      setConsultations(res.consultations || []);
    } catch (_) {}
  }

  useEffect(() => {
    loadDoctors();
    if (isPatient) loadConsultations();
  }, [isPatient]);

  useEffect(() => {
    if (!isPatient) return;
    const socket = io("/", { auth: { token: getStoredToken() } });
    socket.on("doctor:status-changed", (doc) => {
      setDoctors((prev) => prev.map((d) => (d.id === doc.id ? doc : d)));
    });
    socket.on("consultation:updated", (updated) => {
      setConsultations((prev) => {
        const exists = prev.some((c) => c.id === updated.id);
        return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
      });
      setSelectedConsult((prev) => (prev && prev.id === updated.id ? updated : prev));
    });
    return () => socket.disconnect();
  }, [isPatient]);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError("");
    try {
      const url = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const res = await apiFetch(url, {
        method: "POST",
        body: JSON.stringify(authForm)
      });
      if (res.user.role !== "patient") {
        setAuthError("Please use a patient account here (or switch to Doctor / Admin tab).");
        return;
      }
      setStoredToken(res.token);
      onAuthChange(res.user);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function quickDemoLogin() {
    setAuthError("");
    try {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: "aarav@queueless.local", password: "patient123" })
      });
      setStoredToken(res.token);
      onAuthChange(res.user);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleRequestConsult(e) {
    e.preventDefault();
    setReqError("");
    setSubmitting(true);
    try {
      const res = await apiFetch("/api/consultations", {
        method: "POST",
        body: JSON.stringify({
          doctor_id: Number(reqForm.doctor_id),
          symptoms: reqForm.symptoms,
          notes: reqForm.notes
        })
      });

      if (reqFile && res.consultation?.id) {
        const fd = new FormData();
        fd.append("document", reqFile);
        await apiFetch(`/api/consultations/${res.consultation.id}/documents`, {
          method: "POST",
          body: fd
        });
      }

      setReqForm({ doctor_id: "", symptoms: "", notes: "" });
      setReqFile(null);
      await loadConsultations();
      setSelectedConsult(res.consultation);
    } catch (err) {
      setReqError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelRequest(id) {
    try {
      await apiFetch(`/api/consultations/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "Rejected" })
      });
      await loadConsultations();
    } catch (_) {}
  }

  if (selectedConsult && isPatient) {
    return (
      <ConsultationRoom
        consultation={selectedConsult}
        currentUser={currentUser}
        onBack={() => { setSelectedConsult(null); loadConsultations(); }}
        onStatusChange={(u) => setSelectedConsult(u)}
      />
    );
  }

  const onlineDoctors = doctors.filter((d) => d.online_available);
  const activeConsults = consultations.filter((c) => !["Completed", "Rejected"].includes(c.status));
  const historyConsults = consultations.filter((c) => ["Completed", "Rejected"].includes(c.status));

  return (
    <div className="grid-12">
      {/* Available Doctors */}
      <div className="col-12">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title"><Stethoscope size={18} color="#0d9488" /> Doctors for Online Consultation</h2>
              <p className="card-subtitle">Real-time online/offline availability</p>
            </div>
            {isPatient && (
              <div className="flex-row">
                <span className="text-muted">Signed in as <strong>{currentUser.name}</strong></span>
                <button className="btn btn-outline btn-sm" onClick={() => { setStoredToken(""); onAuthChange(null); }}>
                  <LogOut size={14} /> Sign Out
                </button>
              </div>
            )}
          </div>

          <div className="doctor-grid">
            {doctors.map((d) => (
              <div key={d.id} className={`doctor-card ${d.online_available ? "" : "unavail"}`}>
                <div className="flex-row" style={{ justifyContent: "space-between" }}>
                  <strong>{d.name}</strong>
                  <span className={`badge ${d.online_available ? "badge-avail" : "badge-unavail"}`}>
                    {d.online_available ? "Online" : "Offline"}
                  </span>
                </div>
                <div className="text-muted">{d.specialty}</div>
                {isPatient && d.online_available && (
                  <button
                    className="btn btn-primary btn-sm mt-2"
                    onClick={() => setReqForm((f) => ({ ...f, doctor_id: String(d.id) }))}
                  >
                    Select Doctor
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {!isPatient ? (
        <div className="col-6" style={{ gridColumn: "span 6" }}>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Patient Sign In / Register</h2>
                <p className="card-subtitle">Secure access for private chat, video calls, and medical records</p>
              </div>
              <button className="btn btn-blue btn-sm" onClick={quickDemoLogin}>
                Demo Patient (Aarav)
              </button>
            </div>

            <div className="tab-group" style={{ marginBottom: 14 }}>
              <button className={`tab-btn ${authMode === "login" ? "active" : ""}`} onClick={() => setAuthMode("login")}>Sign In</button>
              <button className={`tab-btn ${authMode === "register" ? "active" : ""}`} onClick={() => setAuthMode("register")}>Create Account</button>
            </div>

            <form className="form-grid" onSubmit={handleAuthSubmit}>
              {authMode === "register" && (
                <>
                  <div>
                    <label>Full Name *</label>
                    <input value={authForm.name} onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })} required />
                  </div>
                  <div>
                    <label>Phone Number</label>
                    <input value={authForm.phone} onChange={(e) => setAuthForm({ ...authForm, phone: e.target.value })} />
                  </div>
                </>
              )}
              <div>
                <label>Email *</label>
                <input type="email" value={authForm.email} onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} required />
              </div>
              <div>
                <label>Password *</label>
                <input type="password" value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} required />
              </div>
              {authError && <div className="alert-banner alert-error">{authError}</div>}
              <button type="submit" className="btn btn-primary">
                {authMode === "login" ? "Sign In to Consultations" : "Register & Continue"}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <>
          {/* Request Consultation */}
          <div className="col-5">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title"><Send size={17} color="#0284c7" /> Request Online Consultation</h2>
                  <p className="card-subtitle">Share symptoms & optional medical documents</p>
                </div>
              </div>

              <form className="form-grid" onSubmit={handleRequestConsult}>
                <div>
                  <label>Select Online Doctor *</label>
                  <select
                    value={reqForm.doctor_id}
                    onChange={(e) => setReqForm({ ...reqForm, doctor_id: e.target.value })}
                    required
                  >
                    <option value="">-- Choose an online doctor --</option>
                    {onlineDoctors.map((d) => (
                      <option key={d.id} value={d.id}>{d.name} ({d.specialty})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label>Symptoms *</label>
                  <textarea
                    rows={3}
                    value={reqForm.symptoms}
                    onChange={(e) => setReqForm({ ...reqForm, symptoms: e.target.value })}
                    placeholder="Describe your symptoms, duration, and severity..."
                    required
                  />
                </div>

                <div>
                  <label>Additional Notes (Allergies, Medications)</label>
                  <input
                    value={reqForm.notes}
                    onChange={(e) => setReqForm({ ...reqForm, notes: e.target.value })}
                    placeholder="Optional notes"
                  />
                </div>

                <div>
                  <label>Attach Medical Document (Optional, PDF/Image)</label>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.txt"
                    onChange={(e) => setReqFile(e.target.files?.[0] || null)}
                  />
                </div>

                {reqError && <div className="alert-banner alert-error">{reqError}</div>}
                <button type="submit" className="btn btn-primary" disabled={submitting || onlineDoctors.length === 0}>
                  {submitting ? "Sending Request..." : "Request Consultation"}
                </button>
              </form>
            </div>
          </div>

          {/* Active & History */}
          <div className="col-7">
            <div className="card">
              <div className="card-header">
                <h2 className="card-title"><Video size={18} color="#0d9488" /> My Active Consultations</h2>
              </div>
              {activeConsults.length === 0 ? (
                <p className="text-muted">No active consultations. Request one on the left!</p>
              ) : (
                <div className="form-grid">
                  {activeConsults.map((c) => (
                    <div key={c.id} className="doctor-card">
                      <div className="flex-row" style={{ justifyContent: "space-between" }}>
                        <div>
                          <strong>{c.doctor_name}</strong> <span className="text-muted">({c.doctor_specialty})</span>
                          <div className="text-muted">Symptoms: {c.symptoms}</div>
                        </div>
                        <ConsultStatusBadge status={c.status} />
                      </div>
                      <div className="flex-row mt-2">
                        <button className="btn btn-primary btn-sm" onClick={() => setSelectedConsult(c)}>
                          <MessageSquare size={14} /> Open Chat & Video Room
                        </button>
                        {c.status === "Requested" && (
                          <button className="btn btn-danger btn-sm" onClick={() => cancelRequest(c.id)}>
                            Cancel Request
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card mt-4">
              <div className="card-header">
                <h2 className="card-title"><History size={18} color="#0284c7" /> Consultation History</h2>
              </div>
              {historyConsults.length === 0 ? (
                <p className="text-muted">No past consultations yet.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Doctor</th>
                        <th>Symptoms</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyConsults.map((c) => (
                        <tr key={c.id}>
                          <td><strong>{c.doctor_name}</strong></td>
                          <td>{c.symptoms}</td>
                          <td><ConsultStatusBadge status={c.status} /></td>
                          <td>
                            <button className="btn btn-outline btn-sm" onClick={() => setSelectedConsult(c)}>
                              View Transcript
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
        </>
      )}
    </div>
  );
}
