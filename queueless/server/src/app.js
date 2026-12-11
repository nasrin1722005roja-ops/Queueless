const express = require("express");
const cors = require("cors");
const authRoutes = require("./routes/auth");
const queueRoutes = require("./routes/queue");
const consultationRoutes = require("./routes/consultations");

const app = express();

app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: Date.now() });
});

app.use("/api/auth", authRoutes);
app.use("/api", queueRoutes);
app.use("/api/consultations", consultationRoutes);

// Centralized error handler (including multer errors)
app.use((err, req, res, next) => {
  console.error(err);
  if (err && err.message) {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: "Internal server error" });
});

module.exports = app;
