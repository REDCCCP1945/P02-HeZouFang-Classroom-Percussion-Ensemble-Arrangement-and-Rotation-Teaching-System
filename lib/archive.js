"use strict";

const VALID_STATUS = ["completed", "absent", "replaced", "incomplete"];

function confirmPlan(plan, confirmation, instrumentNames) {
  const round = confirmation.round;
  if (!Number.isInteger(round) || round < 1 || round > plan.rounds) throw new Error("轮次不合法");
  const statusMap = confirmation.statuses || {};
  const entries = [];
  for (const a of plan.assignments) {
    if (a.round !== round) continue;
    const status = statusMap[a.studentId] || confirmation.defaultStatus || "completed";
    if (VALID_STATUS.indexOf(status) < 0) throw new Error("状态不合法：" + status);
    entries.push({ round: round, studentId: a.studentId, studentName: a.studentName, task: a.task, action: a.action, partId: a.partId, status: status });
  }
  const completedRounds = Array.from(new Set((plan.completedRounds || []).concat([round]))).sort(function (a, b) { return a - b; });
  const record = {
    round: round,
    confirmedAt: confirmation.confirmedAt || new Date().toISOString(),
    entries: entries,
    note: confirmation.note || ""
  };
  const records = (plan.records || []).filter(function (r) { return r.round !== round; }).concat([record]);
  records.sort(function (a, b) { return a.round - b.round; });
  const updated = Object.assign({}, plan, { completedRounds: completedRounds, records: records });
  return { plan: updated, stats: buildStats(updated, instrumentNames || []) };
}

function buildStats(plan, instrumentNames) {
  const students = {};
  const ensure = function (id, name) {
    if (!students[id]) {
      students[id] = {
        studentId: id,
        studentName: name,
        instrumentSeconds: 0,
        instrumentRounds: 0,
        instrumentsTouched: [],
        partsServed: [],
        pendingInstruments: [],
        completedRounds: [],
        absentRounds: [],
        incompleteRounds: []
      };
    }
    return students[id];
  };
  for (const a of plan.assignments) {
    ensure(a.studentId, a.studentName);
  }
  const recordByRound = {};
  (plan.records || []).forEach(function (r) { recordByRound[r.round] = r; });
  for (const rec of plan.records || []) {
    for (const entry of rec.entries) {
      const s = ensure(entry.studentId, entry.studentName);
      if (entry.status === "completed") {
        s.completedRounds.push(rec.round);
        if (entry.task === "instrument" && entry.action) {
          s.instrumentSeconds += plan.roundSeconds;
          s.instrumentRounds += 1;
          if (s.instrumentsTouched.indexOf(entry.action) < 0) s.instrumentsTouched.push(entry.action);
        }
        if (entry.partId && s.partsServed.indexOf(entry.partId) < 0) s.partsServed.push(entry.partId);
      } else if (entry.status === "absent") {
        s.absentRounds.push(rec.round);
      } else if (entry.status === "incomplete") {
        s.incompleteRounds.push(rec.round);
      }
    }
  }
  for (const key of Object.keys(students)) {
    const s = students[key];
    s.pendingInstruments = (instrumentNames || []).filter(function (name) {
      return s.instrumentsTouched.indexOf(name) < 0;
    });
  }
  return students;
}

function observationSummary(observations) {
  const byStudent = {};
  for (const o of observations || []) {
    if (!byStudent[o.studentId]) {
      byStudent[o.studentId] = { studentId: o.studentId, stableBeat: 0, restEntry: 0, ensemble: 0, total: 0 };
    }
    const item = byStudent[o.studentId];
    if (o.stableBeat) item.stableBeat += 1;
    if (o.restEntry) item.restEntry += 1;
    if (o.ensemble) item.ensemble += 1;
    item.total += 1;
  }
  return byStudent;
}

module.exports = { confirmPlan: confirmPlan, buildStats: buildStats, observationSummary: observationSummary, VALID_STATUS: VALID_STATUS };
