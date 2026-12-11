const { Server } = require("socket.io");
const db = require("./db");
const { verifyToken } = require("./middleware/auth");

function canAccessConsultation(user, consultation) {
  if (!user || !consultation) return false;
  if (user.role === "admin") return true;
  if (user.role === "patient") return consultation.patient_user_id === user.id;
  if (user.role === "doctor") return consultation.doctor_id === user.doctorId;
  return false;
}

function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST", "PATCH", "DELETE"]
    }
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (!token) {
      return next(new Error("Authentication required"));
    }
    try {
      socket.user = verifyToken(token);
      next();
    } catch (err) {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.user;
    socket.join(`user:${user.id}`);
    if (user.role === "doctor" && user.doctorId) {
      socket.join(`doctor:${user.doctorId}`);
    }
    if (user.role === "admin") {
      socket.join("admin");
    }

    socket.on("consultation:join", ({ consultationId }) => {
      const id = Number(consultationId);
      const c = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
      if (canAccessConsultation(user, c)) {
        socket.join(`consultation:${id}`);
        socket.emit("consultation:joined", { consultationId: id });
      } else {
        socket.emit("consultation:error", { error: "Access denied to consultation room" });
      }
    });

    socket.on("consultation:leave", ({ consultationId }) => {
      socket.leave(`consultation:${Number(consultationId)}`);
    });

    socket.on("consultation:message", ({ consultationId, message }) => {
      const id = Number(consultationId);
      if (!message || !String(message).trim()) return;
      const c = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
      if (!canAccessConsultation(user, c)) return;

      const info = db
        .prepare(`
          INSERT INTO consultation_messages (consultation_id, sender_user_id, sender_role, sender_name, message, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(id, user.id, user.role, user.name, String(message).trim(), Date.now());

      const saved = db.prepare("SELECT * FROM consultation_messages WHERE id = ?").get(info.lastInsertRowid);
      io.to(`consultation:${id}`).emit("consultation:message", saved);
    });

    // WebRTC Signaling Events
    const relaySignal = (eventName) => {
      socket.on(eventName, (payload = {}) => {
        const id = Number(payload.consultationId);
        const c = db.prepare("SELECT * FROM consultations WHERE id = ?").get(id);
        if (!canAccessConsultation(user, c)) return;
        socket.to(`consultation:${id}`).emit(eventName, {
          ...payload,
          fromUserId: user.id,
          fromRole: user.role,
          fromName: user.name
        });
      });
    };

    relaySignal("webrtc:call-start");
    relaySignal("webrtc:offer");
    relaySignal("webrtc:answer");
    relaySignal("webrtc:ice-candidate");
    relaySignal("webrtc:call-end");
  });

  return io;
}

module.exports = { initSocket };
