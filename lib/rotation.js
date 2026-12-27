"use strict";

const { computeCapacity } = require("./capacity");
const { requiredParts } = require("./rhythm");
const { buildSubstitutions } = require("./substitute");

function totalSets(instruments) {
  return (instruments || []).filter(function (i) { return i.enabled !== false && i.sets > 0; })
    .reduce(function (sum, i) { return sum + i.sets; }, 0);
}

function activeStudents(students, absentIds) {
  const absent = new Set(absentIds || []);
  return (students || []).filter(function (s) { return !absent.has(s.id); });
}

function distributeGroups(students, rounds, experience) {
  const exp = experience || {};
  const sorted = students.slice().sort(function (a, b) {
    const ea = Number((exp[a.id] || {}).total || 0);
    const eb = Number((exp[b.id] || {}).total || 0);
    if (ea !== eb) return ea - eb;
    return String(a.id).localeCompare(String(b.id));
  });
  const groups = [];
  for (let r = 0; r < rounds; r++) groups.push([]);
  const size = Math.ceil(sorted.length / rounds);
  sorted.forEach(function (student, index) {
    const g = Math.min(rounds - 1, Math.floor(index / size));
    groups[g].push(student);
  });
  return groups;
}

function instrumentSeats(instruments) {
  const seats = [];
  for (const ins of instruments) {
    if (ins.enabled === false || ins.sets <= 0) continue;
    for (let i = 0; i < ins.sets; i++) {
      seats.push({ instrumentId: ins.id, instrumentName: ins.name, seat: ins.name + "-" + (i + 1) });
    }
  }
  return seats;
}

function partForInstrument(piece, instrumentName) {
  const part = piece.parts.find(function (p) {
    return p.instrument === instrumentName && p.events.some(function (e) { return !e.rest; });
  });
  return part ? part.id : null;
}

function buildPlan(input, context) {
  const students = activeStudents(input.students, input.absentStudentIds);
  const instruments = (input.instruments || []).filter(function (i) { return i.enabled !== false && i.sets > 0; });
  const piece = input.piece;
  const goals = piece.goals || [];
  const rules = context.rules;
  const sets = totalSets(instruments);
  if (students.length === 0) throw new Error("到课学生为空");
  if (sets === 0) throw new Error("没有可用器材套数");
  const capacity = computeCapacity({
    studentCount: students.length,
    sets: sets,
    roundSeconds: input.roundSeconds,
    swapSeconds: input.swapSeconds,
    lessonMinutes: input.lessonMinutes === undefined ? null : input.lessonMinutes
  });
  const requestedRounds = input.rounds ? Math.min(input.rounds, capacity.rounds) : capacity.rounds;
  const rounds = Math.max(1, requestedRounds);
  const substitutions = buildSubstitutions(piece, instruments, goals, rules);
  const subsByPart = {};
  substitutions.forEach(function (s) { subsByPart[s.partId] = s; });
  const required = requiredParts(piece);
  const seats = instrumentSeats(instruments);
  const experience = input.experience || {};
  const groups = distributeGroups(students, rounds, experience);
  const swaps = [];
  const assignments = [];
  const conflicts = [];

  for (let r = 0; r < rounds; r++) {
    const instrumentGroup = groups[r];
    const round = r + 1;
    const roundSeats = seats.slice();
    const remaining = instrumentGroup.slice();
    const partCovered = {};
    let seatIndex = 0;
    for (const seat of roundSeats) {
      if (remaining.length === 0) break;
      remaining.sort(function (a, b) {
        const ea = Number(((experience[a.id] || {})[seat.instrumentName]) || 0);
        const eb = Number(((experience[b.id] || {})[seat.instrumentName]) || 0);
        if (ea !== eb) return ea - eb;
        const ta = Number((experience[a.id] || {}).total || 0);
        const tb = Number((experience[b.id] || {}).total || 0);
        if (ta !== tb) return ta - tb;
        return String(a.id).localeCompare(String(b.id));
      });
      const student = remaining.shift();
      const partId = partForInstrument(piece, seat.instrumentName);
      partCovered[partId || ""] = true;
      assignments.push({
        round: round,
        group: round,
        studentId: student.id,
        studentName: student.name,
        task: "instrument",
        action: seat.instrumentName,
        instrumentId: seat.instrumentId,
        instrumentName: seat.instrumentName,
        partId: partId,
        seat: seat.seat,
        fixedSeat: !!student.fixedSeat
      });
      seatIndex += 1;
    }
    const usableSubs = substitutions.filter(function (s) { return !s.irreplaceable && s.action; });
    remaining.forEach(function (student, index) {
      const sub = usableSubs[index % Math.max(1, usableSubs.length)] || null;
      assignments.push({
        round: round,
        group: round,
        studentId: student.id,
        studentName: student.name,
        task: sub ? "substitute" : "body",
        action: sub ? sub.action : "拍手",
        instrumentId: null,
        instrumentName: "",
        partId: sub ? sub.partId : null,
        seat: student.fixedSeat ? "固定席位" : "",
        fixedSeat: !!student.fixedSeat
      });
    });
    for (const partId of required) {
      if (partCovered[partId]) continue;
      const sub = subsByPart[partId];
      const part = piece.parts.find(function (p) { return p.id === partId; });
      if (!part) continue;
      const action = sub && !sub.irreplaceable ? sub.action : (sub && sub.irreplaceable ? "" : part.instrument);
      if (!action) {
        conflicts.push("第" + round + "轮：" + part.name + "（" + part.instrument + "）不可替代，无法满足必需声部完整");
        continue;
      }
      const bodyGroup = groups[(r + 1) % rounds];
      const candidate = bodyGroup.find(function (s) {
        return !assignments.some(function (a) { return a.round === round && a.studentId === s.id && a.task !== "body"; });
      });
      if (!candidate) {
        conflicts.push("第" + round + "轮：缺少可承担" + part.name + "的学生");
        continue;
      }
      const target = assignments.find(function (a) { return a.round === round && a.studentId === candidate.id; });
      if (target) {
        target.task = sub && !sub.irreplaceable ? "substitute" : "body";
        target.action = action;
        target.partId = partId;
        partCovered[partId] = true;
      }
    }
    const bodyTasks = ["拍手", "拍腿", "口念节奏"];
    const bodyPart = function (action) {
      const part = piece.parts.find(function (p) { return p.instrument === action && p.events.some(function (e) { return !e.rest; }); });
      return part ? part.id : null;
    };
    for (let g = 0; g < rounds; g++) {
      if (g === r) continue;
      const offset = (g - r + rounds) % 3;
      const bodyAction = bodyTasks[offset];
      for (const student of groups[g]) {
        const existing = assignments.find(function (a) { return a.round === round && a.studentId === student.id; });
        if (existing) {
          if (existing.task === "body") {
            existing.action = bodyAction;
            existing.partId = bodyPart(bodyAction);
          }
          continue;
        }
        assignments.push({
          round: round,
          group: g + 1,
          studentId: student.id,
          studentName: student.name,
          task: "body",
          action: bodyAction,
          instrumentId: null,
          instrumentName: "",
          partId: bodyPart(bodyAction),
          seat: student.fixedSeat ? "固定席位" : "",
          fixedSeat: !!student.fixedSeat
        });
      }
    }
    for (const partId of required) {
      if (partCovered[partId]) continue;
      const part = piece.parts.find(function (p) { return p.id === partId; });
      if (!part) continue;
      if (["拍手", "拍腿", "口念节奏"].indexOf(part.instrument) >= 0) {
        const target = assignments.find(function (a) { return a.round === round && a.task === "body"; });
        if (target) {
          target.action = part.instrument;
          target.partId = partId;
          partCovered[partId] = true;
        }
      }
    }
    if (r < rounds - 1) {
      const measuresPerRound = input.measuresPerRound || 4;
      swaps.push({
        afterRound: round,
        nextRound: round + 1,
        atMeasure: measuresPerRound,
        advanceNoticeMeasures: 1,
        continuous: !!piece.continuous,
        policy: piece.continuous ? "连续乐段无交接时间：换位安排在完整演奏结束后" : "乐句结束或教师确认暂停后切换席位"
      });
    }
  }

  return {
    id: input.id || ("plan_" + Date.now()),
    classId: input.classId,
    className: input.className || "",
    pieceId: piece.id,
    pieceTitle: piece.title,
    rounds: rounds,
    roundSeconds: input.roundSeconds,
    swapSeconds: input.swapSeconds,
    capacity: capacity,
    substitutions: substitutions,
    requiredParts: required,
    groups: groups.map(function (members, index) {
      return { group: index + 1, members: members.map(function (m) { return m.id; }) };
    }),
    assignments: assignments,
    swaps: swaps,
    conflicts: conflicts,
    completedRounds: [],
    status: conflicts.length ? "conflict" : "ready"
  };
}

function validatePlan(plan) {
  const problems = [];
  const seenSeats = new Set();
  for (const a of plan.assignments) {
    if (a.task === "instrument") {
      const key = a.round + "|" + a.seat;
      if (seenSeats.has(key)) problems.push("同一套器材在同一轮重复分配：" + a.seat);
      seenSeats.add(key);
    }
  }
  const byRound = {};
  for (const a of plan.assignments) {
    (byRound[a.round] = byRound[a.round] || []).push(a);
  }
  for (const round of Object.keys(byRound)) {
    const list = byRound[round];
    const ids = new Set(list.map(function (a) { return a.studentId; }));
    if (ids.size !== list.length) problems.push("第" + round + "轮存在学生重复分配");
    for (const partId of plan.requiredParts || []) {
      const covered = list.some(function (a) { return a.partId === partId && a.action; });
      if (!covered && !(plan.conflicts || []).length) problems.push("第" + round + "轮必需声部未覆盖：" + partId);
    }
  }
  return problems;
}

module.exports = { buildPlan: buildPlan, validatePlan: validatePlan, totalSets: totalSets };
