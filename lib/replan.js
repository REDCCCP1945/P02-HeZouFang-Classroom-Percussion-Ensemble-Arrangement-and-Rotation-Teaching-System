"use strict";

const { buildPlan } = require("./rotation");

function replan(plan, change, context) {
  const completed = new Set(plan.completedRounds || []);
  const absent = new Set(change.absentStudentIds || []);
  const disabled = new Set(change.disabledInstrumentIds || []);
  const locked = new Set(change.lockedStudentIds || []);
  const totalRounds = change.remainingRounds === undefined ? plan.rounds : change.remainingRounds;
  if (!Number.isInteger(totalRounds) || totalRounds < 0) throw new Error("剩余轮次不合法");
  const maxCompleted = completed.size ? Math.max.apply(null, Array.from(completed)) : 0;
  if (totalRounds <= maxCompleted) {
    return {
      plan: Object.assign({}, plan, { status: "finished", replan: { absent: Array.from(absent), disabled: Array.from(disabled), remainingRounds: totalRounds, changes: [], conflicts: [] } }),
      conflicts: []
    };
  }
  const instruments = (context.instruments || []).filter(function (i) { return !disabled.has(i.id); });
  const students = (context.students || []).filter(function (s) { return !absent.has(s.id); });
  let rebuilt;
  try {
    rebuilt = buildPlan({
      id: plan.id,
      classId: plan.classId,
      className: plan.className,
      piece: context.piece,
      students: students,
      instruments: instruments,
      roundSeconds: plan.roundSeconds,
      swapSeconds: plan.swapSeconds,
      rounds: totalRounds,
      measuresPerRound: plan.measuresPerRound,
      experience: change.experience || {},
      absentStudentIds: []
    }, context);
  } catch (err) {
    const conflicts = [err.message || String(err)];
    const kept = plan.assignments.filter(function (a) { return completed.has(a.round); });
    return {
      plan: Object.assign({}, plan, {
        conflicts: conflicts,
        status: "conflict",
        replan: {
          absent: Array.from(absent),
          disabled: Array.from(disabled),
          remainingRounds: totalRounds,
          changes: [],
          conflicts: conflicts,
          completedRounds: Array.from(completed)
        }
      }),
      conflicts: conflicts
    };
  }
  const merged = [];
  for (const a of plan.assignments) {
    if (completed.has(a.round)) merged.push(a);
  }
  for (const a of rebuilt.assignments) {
    if (completed.has(a.round)) continue;
    if (absent.has(a.studentId)) continue;
    if (a.task === "instrument" && a.instrumentId && disabled.has(a.instrumentId)) continue;
    const lockedOld = locked.has(a.studentId)
      ? plan.assignments.find(function (old) { return old.round === a.round && old.studentId === a.studentId; })
      : null;
    if (lockedOld && !(lockedOld.task === "instrument" && lockedOld.instrumentId && disabled.has(lockedOld.instrumentId))) {
      merged.push(Object.assign({}, lockedOld, { locked: true }));
    } else {
      merged.push(a);
    }
  }
  const changes = [];
  for (const round of Object.keys(Array.from({ length: totalRounds }, function (_, i) { return i + 1; }).reduce(function (acc, r) { acc[r] = r; return acc; }, {}))) {
    const r = Number(round);
    if (completed.has(r)) continue;
    const before = plan.assignments.filter(function (a) { return a.round === r; });
    const after = merged.filter(function (a) { return a.round === r; });
    const beforeMap = {};
    before.forEach(function (a) { beforeMap[a.studentId] = a; });
    const changedStudents = [];
    const groups = new Set();
    for (const a of after) {
      const old = beforeMap[a.studentId];
      if (!old || old.action !== a.action || old.partId !== a.partId || old.group !== a.group) {
        changedStudents.push(a.studentId);
        groups.add(a.group);
      }
    }
    if (changedStudents.length) changes.push({ round: r, groups: Array.from(groups).sort(), studentIds: changedStudents });
  }
  const conflicts = rebuilt.conflicts.slice();
  const result = Object.assign({}, plan, {
    rounds: totalRounds,
    assignments: merged,
    swaps: rebuilt.swaps.filter(function (s) { return !completed.has(s.afterRound); }),
    conflicts: conflicts,
    status: conflicts.length ? "conflict" : "ready",
    replan: {
      absent: Array.from(absent),
      disabled: Array.from(disabled),
      remainingRounds: totalRounds,
      changes: changes,
      conflicts: conflicts,
      completedRounds: Array.from(completed)
    }
  });
  return { plan: result, conflicts: conflicts };
}

module.exports = { replan: replan };
