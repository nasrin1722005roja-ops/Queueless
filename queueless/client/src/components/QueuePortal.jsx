import React, { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api";
import { Bell, Clock, Search, UserPlus, AlertTriangle, CheckCircle2 } from "lucide-react";

const ISSUE_OPTIONS = [
  { value: "Fever", label: "Fever (8 min)" },
  { value: "Headache", label: "Headache (10 min)" },
  { value: "Fracture", label: "Fracture (45 min)" },
  { value: "Minor Injury", label: "Minor Injury (15 min)" },
  { value: "General Checkup", label: "General Checkup (10 min)" },
  { value: "Other", label: "Other / Custom Issue (15 min)" }
];

function playChime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch (_) {}
}

function StatusBadge({ status }) {
  if (status === "Waiting") return <span className="badge badge-waiting">Waiting</span>;
  if (status === "In Consultation") return <span className="badge badge-consult">In Consultation</span>;
  return <span className="badge badge-done">Completed</span>;
}

export default function QueuePortal() {
  const [doctors, setDoctors] = useState([]);
  const [queue, setQueue] = useState([]);
  const [filterDoc, setFilterDoc] = useState("all");
  const [activeToken, setActiveToken] = useState(() => localStorage.getItem("queueless_my_token") || "");
  const [lookupInput, setLookupInput] = useState(() => localStorage.getItem("queueless_my_token") || "");
  const [trackedPatient, setTrackedPatient] = useState(null);
  const [lookupError, setLookupError] = useState("");
  const [chimeEnabled, setChimeEnabled] = useState(true);
  const lastAlertKeyRef = useRef("");

  // Registration form
  const [form, setForm] = useState({
    name: "",
    age: "",
    phone: "",
    issue_type: "Fever",
    issue_description: "",
    doctor_id: "auto"
  });
  const [regError, setRegError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function refreshData(tokenToFetch = activeToken) {
    try {
      const [docRes, queueRes] = await Promise.all([
        apiFetch("/api/doctors"),
        apiFetch("/api/queue?status=active")
      ]);
      setDoctors(docRes.doctors || []);
      setQueue(queueRes.patients || []);

      if (tokenToFetch) {
        try {
          const tokRes = await apiFetch(`/api/tokens/${encodeURIComponent(tokenToFetch)}`);
          setTrackedPatient(tokRes.patient);
          setLookupError("");
        } catch (err) {
          setTrackedPatient(null);
          setLookupError(err.message);
        }
      }
    } catch (_) {}
  }

  useEffect(() => {
    refreshData(activeToken);
    const id = setInterval(() => refreshData(activeToken), 5000);
    return () => clearInterval(id);
  }, [activeToken]);

  useEffect(() => {
    if (!trackedPatient) return;
    if (trackedPatient.status === "Waiting" && trackedPatient.patients_ahead <= 2) {
      const key = `${trackedPatient.token}-${trackedPatient.status}-${trackedPatient.patients_ahead}`;
      if (key !== lastAlertKeyRef.current && chimeEnabled) {
        lastAlertKeyRef.current = key;
        playChime();
      }
    }
  }, [trackedPatient, chimeEnabled]);

  async function handleRegister(e) {
    e.preventDefault();
    setRegError("");
    setSubmitting(true);
    try {
      const res = await apiFetch("/api/patients", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          age: Number(form.age)
        })
      });
      const newToken = res.patient.token;
      localStorage.setItem("queueless_my_token", newToken);
      setActiveToken(newToken);
      setLookupInput(newToken);
      setForm({ name: "", age: "", phone: "", issue_type: "Fever", issue_description: "", doctor_id: "auto" });
      await refreshData(newToken);
    } catch (err) {
      setRegError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function handleLookup(code) {
    const clean = (code || lookupInput || "").trim().toUpperCase();
    if (!clean) return;
    localStorage.setItem("queueless_my_token", clean);
    setActiveToken(clean);
    setLookupInput(clean);
  }

  const filteredQueue = queue.filter((p) => filterDoc === "all" || p.doctor_id === Number(filterDoc));

  return (
    <div className="grid-12">
      {/* Left: Patient Check-In */}
      <div className="col-5">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title"><UserPlus size={18} color="#0d9488" /> Patient Queue Check-In</h2>
              <p className="card-subtitle">Register to receive your unique token & estimated waiting time</p>
            </div>
          </div>

          <form className="form-grid" onSubmit={handleRegister}>
            <div>
              <label htmlFor="qName">Full Name *</label>
              <input
                id="qName"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Aarav Sharma"
                required
              />
            </div>

            <div className="form-row-2">
              <div>
                <label htmlFor="qAge">Age *</label>
                <input
                  id="qAge"
                  type="number"
                  min="0"
                  max="120"
                  value={form.age}
                  onChange={(e) => setForm({ ...form, age: e.target.value })}
                  placeholder="32"
                  required
                />
              </div>
              <div>
                <label htmlFor="qPhone">Phone Number *</label>
                <input
                  id="qPhone"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="9876543210"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="qIssue">Health Issue *</label>
              <select
                id="qIssue"
                value={form.issue_type}
                onChange={(e) => setForm({ ...form, issue_type: e.target.value })}
              >
                {ISSUE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="qNotes">Symptom Notes / Description (Optional)</label>
              <textarea
                id="qNotes"
                rows={2}
                value={form.issue_description}
                onChange={(e) => setForm({ ...form, issue_description: e.target.value })}
                placeholder="Briefly describe symptoms..."
              />
            </div>

            <div>
              <label htmlFor="qDoctor">Preferred Doctor</label>
              <select
                id="qDoctor"
                value={form.doctor_id}
                onChange={(e) => setForm({ ...form, doctor_id: e.target.value })}
              >
                <option value="auto">Auto-Assign (Shortest Available Queue)</option>
                {doctors.map((d) => (
                  <option key={d.doctor.id} value={d.doctor.id} disabled={!d.doctor.is_available}>
                    {d.doctor.name} ({d.doctor.specialty}) – {d.doctor.is_available ? `~${d.nextWaitMinutes}m wait` : "Unavailable"}
                  </option>
                ))}
              </select>
            </div>

            {regError && <div className="alert-banner alert-error">{regError}</div>}

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Generating Token..." : "Generate Queue Token"}
            </button>
          </form>
        </div>
      </div>

      {/* Right: Token Tracker & Doctors */}
      <div className="col-7">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title"><Clock size={18} color="#0284c7" /> Live Token Tracker</h2>
              <p className="card-subtitle">Auto-updates every 5 seconds with turn-approaching alerts</p>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, margin: 0, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={chimeEnabled}
                onChange={(e) => setChimeEnabled(e.target.checked)}
                style={{ width: "auto" }}
              />
              <Bell size={14} /> Sound Alert (&le; 2 ahead)
            </label>
          </div>

          <div className="flex-row">
            <input
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value.toUpperCase())}
              placeholder="Enter token (e.g., Q-002)"
              style={{ maxWidth: 220, textTransform: "uppercase" }}
            />
            <button className="btn btn-blue" onClick={() => handleLookup()}>
              <Search size={15} /> Check Status
            </button>
            <div className="flex-row">
              {queue.slice(0, 3).map((p) => (
                <button key={p.token} className="btn btn-outline btn-sm" onClick={() => handleLookup(p.token)}>
                  {p.token}
                </button>
              ))}
            </div>
          </div>

          {lookupError && <div className="alert-banner alert-error mt-3">{lookupError}</div>}

          {trackedPatient && (
            <div className="mt-3">
              {trackedPatient.status === "Waiting" && !trackedPatient.doctor?.is_available && (
                <div className="alert-banner alert-paused">
                  <span><AlertTriangle size={16} style={{ verticalAlign: "middle", marginRight: 6 }} />
                    Doctor Unavailable – Queue Paused. Staff can reassign you or resume shortly.
                  </span>
                </div>
              )}

              {trackedPatient.status === "Waiting" && trackedPatient.doctor?.is_available && trackedPatient.patients_ahead <= 2 && (
                <div className="alert-banner alert-approaching">
                  <span><Bell size={16} style={{ verticalAlign: "middle", marginRight: 6 }} />
                    Turn Approaching! Only {trackedPatient.patients_ahead} patient(s) ahead of you. Please be ready.
                  </span>
                </div>
              )}

              {trackedPatient.status === "In Consultation" && (
                <div className="alert-banner alert-approaching">
                  <span><CheckCircle2 size={16} style={{ verticalAlign: "middle", marginRight: 6 }} />
                    It&apos;s your turn! You are currently In Consultation with {trackedPatient.doctor?.name}.
                  </span>
                </div>
              )}

              <div className="token-hero">
                <div className="flex-row" style={{ justifyContent: "space-between" }}>
                  <div>
                    <div className="text-muted">Queue Token</div>
                    <div className="token-code">{trackedPatient.token}</div>
                    <div style={{ fontWeight: 700 }}>
                      {trackedPatient.name} &bull; {trackedPatient.issue_type} ({trackedPatient.duration_minutes}m)
                    </div>
                    {trackedPatient.issue_description && (
                      <div className="text-muted">{trackedPatient.issue_description}</div>
                    )}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <StatusBadge status={trackedPatient.status} />
                    {trackedPatient.is_priority && (
                      <div className="mt-2"><span className="badge badge-priority">Priority</span></div>
                    )}
                  </div>
                </div>

                <div className="token-metrics">
                  <div className="metric-box">
                    <div className="metric-label">Estimated Wait</div>
                    <div className="metric-val" style={{ color: "var(--primary-dark)" }}>
                      {trackedPatient.status === "Completed"
                        ? "Done"
                        : trackedPatient.status === "In Consultation"
                        ? "Now"
                        : `${trackedPatient.estimated_wait_minutes} min`}
                    </div>
                  </div>
                  <div className="metric-box">
                    <div className="metric-label">Patients Ahead</div>
                    <div className="metric-val">{trackedPatient.patients_ahead}</div>
                  </div>
                  <div className="metric-box">
                    <div className="metric-label">Assigned Doctor</div>
                    <div className="metric-val" style={{ fontSize: "0.95rem" }}>
                      {trackedPatient.doctor?.name || "—"}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Doctors & Queue Load */}
        <div className="card mt-4">
          <div className="card-header">
            <div>
              <h2 className="card-title">Doctors & Queue Load</h2>
              <p className="card-subtitle">Per-doctor queues recalculate automatically</p>
            </div>
          </div>
          <div className="doctor-grid">
            {doctors.map((d) => (
              <div key={d.doctor.id} className={`doctor-card ${d.doctor.is_available ? "" : "unavail"}`}>
                <div className="flex-row" style={{ justifyContent: "space-between" }}>
                  <strong style={{ fontSize: "0.94rem" }}>{d.doctor.name}</strong>
                  <span className={`badge ${d.doctor.is_available ? "badge-avail" : "badge-unavail"}`}>
                    {d.doctor.is_available ? "Available" : "Unavailable"}
                  </span>
                </div>
                <div className="text-muted">{d.doctor.specialty}</div>
                <div style={{ fontSize: "0.82rem" }}>
                  <div>
                    <strong>In Consultation:</strong>{" "}
                    {d.inConsult ? `${d.inConsult.token} (~${d.inConsult.remaining_minutes}m left)` : "None"}
                  </div>
                  <div>
                    <strong>Waiting:</strong> {d.waitingCount} &bull; <strong>New Wait:</strong> ~{d.nextWaitMinutes}m
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Queue Table */}
      <div className="col-12">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">Live Hospital Queue</h2>
              <p className="card-subtitle">Real-time order per doctor (completed patients excluded from wait times)</p>
            </div>
            <select value={filterDoc} onChange={(e) => setFilterDoc(e.target.value)} style={{ maxWidth: 220 }}>
              <option value="all">All Doctors</option>
              {doctors.map((d) => (
                <option key={d.doctor.id} value={d.doctor.id}>{d.doctor.name}</option>
              ))}
            </select>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Assigned Doctor</th>
                  <th>Health Issue</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Patients Ahead</th>
                  <th>Est. Wait</th>
                </tr>
              </thead>
              <tbody>
                {filteredQueue.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-muted" style={{ textAlign: "center", padding: 20 }}>
                      No active patients in queue.
                    </td>
                  </tr>
                ) : (
                  filteredQueue.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.token}</strong>
                        {p.is_priority && <span className="badge badge-priority" style={{ marginLeft: 6 }}>Priority</span>}
                      </td>
                      <td>
                        {p.doctor?.name || "—"}
                        {!p.doctor?.is_available && <span className="badge badge-unavail" style={{ marginLeft: 6 }}>Paused</span>}
                      </td>
                      <td>{p.issue_type}</td>
                      <td>{p.duration_minutes} min</td>
                      <td><StatusBadge status={p.status} /></td>
                      <td>{p.status === "In Consultation" ? "0 (Serving)" : p.patients_ahead}</td>
                      <td>
                        <strong>
                          {p.status === "In Consultation" ? `~${p.remaining_minutes}m left` : `${p.estimated_wait_minutes} min`}
                        </strong>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
