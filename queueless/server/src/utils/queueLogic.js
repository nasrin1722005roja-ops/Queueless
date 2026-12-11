const ISSUE_DURATIONS = {
  "Fever": 8,
  "Headache": 10,
  "Fracture": 45,
  "Minor Injury": 15,
  "General Checkup": 10,
  "Other": 15
};

function getIssueDuration(issueType) {
  return ISSUE_DURATIONS[issueType] || 15;
}

function sortWaitingQueue(a, b) {
  if (Boolean(a.is_priority) !== Boolean(b.is_priority)) {
    return a.is_priority ? -1 : 1;
  }
  if (a.queue_position !== b.queue_position) {
    return a.queue_position - b.queue_position;
  }
  return a.id - b.id;
}

function getInConsultationRemaining(patient, now = Date.now()) {
  if (!patient || patient.status !== "In Consultation") return 0;
  const started = patient.consultation_started_at || now;
  const elapsedMinutes = Math.max(0, Math.floor((now - started) / 60000));
  return Math.max(1, patient.duration_minutes - elapsedMinutes);
}

function computeEnrichedPatients(doctors, patients, now = Date.now()) {
  const enrichedMap = new Map();
  const doctorMap = new Map(doctors.map((d) => [d.id, d]));

  for (const doc of doctors) {
    const docPatients = patients.filter((p) => p.doctor_id === doc.id);
    const inConsult = docPatients.find((p) => p.status === "In Consultation");
    const waiting = docPatients.filter((p) => p.status === "Waiting").sort(sortWaitingQueue);
    const completed = docPatients.filter((p) => p.status === "Completed");

    let runningWait = inConsult ? getInConsultationRemaining(inConsult, now) : 0;

    if (inConsult) {
      enrichedMap.set(inConsult.id, {
        ...inConsult,
        is_priority: Boolean(inConsult.is_priority),
        doctor: { ...doc, is_available: Boolean(doc.is_available), online_available: Boolean(doc.online_available) },
        patients_ahead: 0,
        estimated_wait_minutes: 0,
        remaining_minutes: runningWait
      });
    }

    waiting.forEach((p, idx) => {
      const aheadCount = idx + (inConsult ? 1 : 0);
      enrichedMap.set(p.id, {
        ...p,
        is_priority: Boolean(p.is_priority),
        doctor: { ...doc, is_available: Boolean(doc.is_available), online_available: Boolean(doc.online_available) },
        patients_ahead: aheadCount,
        estimated_wait_minutes: runningWait,
        remaining_minutes: p.duration_minutes
      });
      runningWait += p.duration_minutes;
    });

    completed.forEach((p) => {
      enrichedMap.set(p.id, {
        ...p,
        is_priority: Boolean(p.is_priority),
        doctor: { ...doc, is_available: Boolean(doc.is_available), online_available: Boolean(doc.online_available) },
        patients_ahead: 0,
        estimated_wait_minutes: 0,
        remaining_minutes: 0
      });
    });
  }

  return patients.map((p) => enrichedMap.get(p.id) || { ...p, doctor: doctorMap.get(p.doctor_id) || null });
}

function getDoctorQueueSummary(docId, doctors, enrichedPatients) {
  const doc = doctors.find((d) => d.id === Number(docId));
  const list = enrichedPatients.filter((p) => p.doctor_id === Number(docId));
  const inConsult = list.find((p) => p.status === "In Consultation") || null;
  const waiting = list.filter((p) => p.status === "Waiting").sort(sortWaitingQueue);

  let nextWaitMinutes = inConsult ? inConsult.remaining_minutes : 0;
  for (const w of waiting) {
    nextWaitMinutes += w.duration_minutes;
  }

  return {
    doctor: doc ? { ...doc, is_available: Boolean(doc.is_available), online_available: Boolean(doc.online_available) } : null,
    inConsult,
    waitingCount: waiting.length,
    nextWaitMinutes
  };
}

function pickBestAvailableDoctor(doctors, enrichedPatients) {
  const available = doctors.filter((d) => Boolean(d.is_available));
  if (available.length === 0) return null;
  let best = available[0];
  let bestWait = Infinity;
  for (const d of available) {
    const sum = getDoctorQueueSummary(d.id, doctors, enrichedPatients);
    if (sum.nextWaitMinutes < bestWait) {
      bestWait = sum.nextWaitMinutes;
      best = d;
    }
  }
  return best;
}

module.exports = {
  ISSUE_DURATIONS,
  getIssueDuration,
  sortWaitingQueue,
  getInConsultationRemaining,
  computeEnrichedPatients,
  getDoctorQueueSummary,
  pickBestAvailableDoctor
};
