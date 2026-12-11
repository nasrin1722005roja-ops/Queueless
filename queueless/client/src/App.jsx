import React, { useEffect, useState } from "react";
import { apiFetch, getStoredToken, setStoredToken } from "./api";
import QueuePortal from "./components/QueuePortal";
import PatientConsultationPortal from "./components/PatientConsultationPortal";
import DoctorDashboard from "./components/DoctorDashboard";
import AdminDashboard from "./components/AdminDashboard";
import { Clock, Video, Stethoscope, ShieldCheck } from "lucide-react";

export default function App() {
  const [activeTab, setActiveTab] = useState("queue"); // 'queue' | 'consult' | 'doctor' | 'admin'
  const [currentUser, setCurrentUser] = useState(null);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    apiFetch("/api/auth/me")
      .then((res) => setCurrentUser(res.user))
      .catch(() => {
        setStoredToken("");
        setCurrentUser(null);
      });
  }, []);

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon">Q+</div>
            <div>
              <h1>Queueless</h1>
              <p>Smart Hospital Queue &amp; Online Consultation System</p>
            </div>
          </div>

          <div className="nav-actions">
            <span className="text-muted">
              <span className="live-dot" /> Live Sync
            </span>
            <div className="tab-group" role="tablist">
              <button className={`tab-btn ${activeTab === "queue" ? "active" : ""}`} onClick={() => setActiveTab("queue")}>
                <Clock size={14} /> Hospital Queue
              </button>
              <button className={`tab-btn ${activeTab === "consult" ? "active" : ""}`} onClick={() => setActiveTab("consult")}>
                <Video size={14} /> Online Consultation
              </button>
              <button className={`tab-btn ${activeTab === "doctor" ? "active" : ""}`} onClick={() => setActiveTab("doctor")}>
                <Stethoscope size={14} /> Doctor Portal
              </button>
              <button className={`tab-btn ${activeTab === "admin" ? "active" : ""}`} onClick={() => setActiveTab("admin")}>
                <ShieldCheck size={14} /> Admin Dashboard
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="container">
        {activeTab === "queue" && <QueuePortal />}
        {activeTab === "consult" && (
          <PatientConsultationPortal currentUser={currentUser} onAuthChange={setCurrentUser} />
        )}
        {activeTab === "doctor" && (
          <DoctorDashboard currentUser={currentUser} onAuthChange={setCurrentUser} />
        )}
        {activeTab === "admin" && (
          <AdminDashboard currentUser={currentUser} onAuthChange={setCurrentUser} />
        )}
      </main>
    </div>
  );
}
