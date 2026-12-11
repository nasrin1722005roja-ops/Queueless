import React, { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { apiFetch, downloadProtectedFile, getStoredToken } from "../api";
import {
  Video, VideoOff, Mic, MicOff, PhoneOff, Send, Upload, FileText, Download, ArrowLeft
} from "lucide-react";

const ICE_SERVERS = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

export default function ConsultationRoom({ consultation, currentUser, onBack, onStatusChange }) {
  const [messages, setMessages] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  // WebRTC state
  const [inCall, setInCall] = useState(false);
  const [incomingCall, setIncomingCall] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);

  const socketRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const chatEndRef = useRef(null);

  const isReadOnly = consultation.status === "Completed" || consultation.status === "Rejected";

  useEffect(() => {
    let mounted = true;
    async function loadInitial() {
      try {
        const [msgRes, docRes] = await Promise.all([
          apiFetch(`/api/consultations/${consultation.id}/messages`),
          apiFetch(`/api/consultations/${consultation.id}/documents`)
        ]);
        if (mounted) {
          setMessages(msgRes.messages || []);
          setDocuments(docRes.documents || []);
        }
      } catch (err) {
        if (mounted) setError(err.message);
      }
    }
    loadInitial();

    const socket = io("/", { auth: { token: getStoredToken() } });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("consultation:join", { consultationId: consultation.id });
    });

    socket.on("consultation:message", (msg) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    });

    socket.on("consultation:document", (doc) => {
      setDocuments((prev) => (prev.some((d) => d.id === doc.id) ? prev : [doc, ...prev]));
    });

    socket.on("consultation:updated", (updated) => {
      if (updated.id === consultation.id && onStatusChange) {
        onStatusChange(updated);
      }
    });

    socket.on("webrtc:call-start", () => {
      setIncomingCall(true);
    });

    socket.on("webrtc:offer", async ({ offer }) => {
      try {
        setIncomingCall(false);
        const pc = await ensurePeerConnection(socket);
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("webrtc:answer", { consultationId: consultation.id, answer });
        setInCall(true);
      } catch (err) {
        setError("Video call error: " + err.message);
      }
    });

    socket.on("webrtc:answer", async ({ answer }) => {
      try {
        if (pcRef.current) {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
        }
      } catch (err) {
        setError("WebRTC answer error: " + err.message);
      }
    });

    socket.on("webrtc:ice-candidate", async ({ candidate }) => {
      try {
        if (pcRef.current && candidate) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
        }
      } catch (_) {}
    });

    socket.on("webrtc:call-end", () => {
      cleanupCall(false);
    });

    return () => {
      mounted = false;
      cleanupCall(false);
      socket.emit("consultation:leave", { consultationId: consultation.id });
      socket.disconnect();
    };
  }, [consultation.id]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function ensurePeerConnection(socket) {
    if (!localStreamRef.current) {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
    }
    if (pcRef.current) return pcRef.current;

    const pc = new RTCPeerConnection(ICE_SERVERS);
    localStreamRef.current.getTracks().forEach((track) => {
      pc.addTrack(track, localStreamRef.current);
    });

    pc.ontrack = (event) => {
      if (remoteVideoRef.current && event.streams[0]) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit("webrtc:ice-candidate", {
          consultationId: consultation.id,
          candidate: event.candidate
        });
      }
    };

    pcRef.current = pc;
    return pc;
  }

  async function startVideoCall() {
    setError("");
    try {
      const socket = socketRef.current;
      socket.emit("webrtc:call-start", { consultationId: consultation.id });
      const pc = await ensurePeerConnection(socket);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("webrtc:offer", { consultationId: consultation.id, offer });
      setInCall(true);
      setIncomingCall(false);
    } catch (err) {
      setError("Could not access camera/microphone: " + err.message);
    }
  }

  function cleanupCall(emitEnd = true) {
    if (emitEnd && socketRef.current) {
      socketRef.current.emit("webrtc:call-end", { consultationId: consultation.id });
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setInCall(false);
    setIncomingCall(false);
    setMicMuted(false);
    setCamOff(false);
  }

  function toggleMic() {
    if (!localStreamRef.current) return;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !t.enabled;
      setMicMuted(!t.enabled);
    });
  }

  function toggleCam() {
    if (!localStreamRef.current) return;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !t.enabled;
      setCamOff(!t.enabled);
    });
  }

  function handleSendMessage(e) {
    e.preventDefault();
    if (!chatInput.trim() || !socketRef.current || isReadOnly) return;
    socketRef.current.emit("consultation:message", {
      consultationId: consultation.id,
      message: chatInput.trim()
    });
    setChatInput("");
  }

  async function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const formData = new FormData();
      formData.append("document", file);
      await apiFetch(`/api/consultations/${consultation.id}/documents`, {
        method: "POST",
        body: formData
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div className="flex-row">
          <button className="btn btn-outline btn-sm" onClick={onBack}>
            <ArrowLeft size={14} /> Back
          </button>
          <div>
            <h2 className="card-title">
              Consultation #{consultation.id} &bull; {currentUser.role === "doctor" ? consultation.patient_name : consultation.doctor_name}
            </h2>
            <p className="card-subtitle">
              Symptoms: {consultation.symptoms} {consultation.notes ? `(${consultation.notes})` : ""}
            </p>
          </div>
        </div>
        <span className="badge badge-consult">{consultation.status}</span>
      </div>

      {error && <div className="alert-banner alert-error">{error}</div>}

      {incomingCall && !inCall && (
        <div className="alert-banner alert-approaching">
          <span>Incoming video call...</span>
          <button className="btn btn-primary btn-sm" onClick={startVideoCall}>
            <Video size={14} /> Answer Video Call
          </button>
        </div>
      )}

      <div className="grid-12">
        {/* Video Call & Documents */}
        <div className="col-6">
          <div className="video-stage">
            <div className="video-tile">
              <video ref={localVideoRef} autoPlay playsInline muted />
              <span className="video-label">You ({currentUser.name})</span>
            </div>
            <div className="video-tile">
              <video ref={remoteVideoRef} autoPlay playsInline />
              <span className="video-label">
                {currentUser.role === "doctor" ? consultation.patient_name : consultation.doctor_name}
              </span>
            </div>
          </div>

          <div className="flex-row mt-3">
            {!inCall ? (
              <button className="btn btn-primary" onClick={startVideoCall} disabled={isReadOnly}>
                <Video size={16} /> Start Video Call
              </button>
            ) : (
              <>
                <button className="btn btn-outline" onClick={toggleMic}>
                  {micMuted ? <MicOff size={16} /> : <Mic size={16} />} {micMuted ? "Unmute" : "Mute"}
                </button>
                <button className="btn btn-outline" onClick={toggleCam}>
                  {camOff ? <VideoOff size={16} /> : <Video size={16} />} {camOff ? "Camera On" : "Camera Off"}
                </button>
                <button className="btn btn-danger" onClick={() => cleanupCall(true)}>
                  <PhoneOff size={16} /> End Call
                </button>
              </>
            )}
          </div>

          {/* Medical Documents */}
          <div className="mt-4" style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div className="flex-row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
              <strong style={{ fontSize: "0.92rem" }}>
                <FileText size={15} style={{ verticalAlign: "middle", marginRight: 5 }} />
                Shared Medical Documents ({documents.length})
              </strong>
              {!isReadOnly && (
                <label className="btn btn-outline btn-sm" style={{ margin: 0, cursor: "pointer" }}>
                  <Upload size={14} /> {uploading ? "Uploading..." : "Upload File"}
                  <input type="file" hidden onChange={handleFileUpload} accept=".pdf,.png,.jpg,.jpeg,.webp,.txt" />
                </label>
              )}
            </div>

            {documents.length === 0 ? (
              <p className="text-muted">No documents uploaded yet (PDF, PNG, JPG, TXT up to 5MB).</p>
            ) : (
              <div className="form-grid">
                {documents.map((d) => (
                  <div key={d.id} className="flex-row" style={{ justifyContent: "space-between", background: "var(--bg)", padding: "8px 10px", borderRadius: 8 }}>
                    <span style={{ fontSize: "0.82rem", fontWeight: 600 }}>{d.original_name}</span>
                    <button
                      className="btn btn-blue btn-sm"
                      onClick={() => downloadProtectedFile(`/api/consultations/${consultation.id}/documents/${d.id}/download`, d.original_name)}
                    >
                      <Download size={13} /> Download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Real-time Chat */}
        <div className="col-6">
          <div className="chat-box">
            {messages.length === 0 ? (
              <div className="text-muted" style={{ margin: "auto" }}>No messages yet. Start the conversation!</div>
            ) : (
              messages.map((m) => {
                const mine = m.sender_user_id === currentUser.id;
                return (
                  <div key={m.id} className={`chat-msg ${mine ? "mine" : "theirs"}`}>
                    <div className="chat-meta">{m.sender_name} ({m.sender_role})</div>
                    <div>{m.message}</div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSendMessage} className="flex-row mt-3">
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={isReadOnly ? "Consultation is closed" : "Type your message..."}
              disabled={isReadOnly}
              style={{ flex: 1 }}
            />
            <button type="submit" className="btn btn-primary" disabled={isReadOnly || !chatInput.trim()}>
              <Send size={15} /> Send
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
