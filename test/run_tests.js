"use strict";

const assert = require("assert");
const { computeCapacity } = require("../lib/capacity");
const rhythm = require("../lib/rhythm");
const substitute = require("../lib/substitute");
const rotation = require("../lib/rotation");
const replanLib = require("../lib/replan");
const archive = require("../lib/archive");
const store = require("../lib/store");

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS " + name);
  } catch (e) {
    console.error("FAIL " + name + ": " + e.message);
    process.exitCode = 1;
  }
}

check("容量测算样例40人10套3分钟30秒", function () {
  const c = computeCapacity({ studentCount: 40, sets: 10, roundSeconds: 180, swapSeconds: 30 });
  assert.strictEqual(c.rounds, 4);
  assert.strictEqual(c.neededSeconds, 810);
  assert.strictEqual(c.neededText, "13分30秒");
  assert.strictEqual(c.feasible, true);
  assert.strictEqual(c.practicalSeats, 40);
});

check("课时不足列出缺少时间", function () {
  const c = computeCapacity({ studentCount: 40, sets: 10, roundSeconds: 180, swapSeconds: 30, lessonMinutes: 10 });
  assert.strictEqual(c.feasible, false);
  assert.strictEqual(c.shortfallSeconds, 210);
  assert.strictEqual(c.shortfallText, "3分30秒");
  assert.ok(c.suggestions.length >= 2);
});

check("MusicXML解析拍号速度休止重音与声部", function () {
  const xml = '<score-partwise><work><work-title>测试谱</work-title></work><part-list>' +
    '<score-part id="P1"><part-name>手鼓</part-name></score-part>' +
    '<score-part id="P2"><part-name>响板</part-name></score-part></part-list>' +
    '<part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' +
    '<note><unpitched/><duration>2</duration><notations><articulations><accent/></articulations></notations></note>' +
    '<note><unpitched/><duration>2</duration></note><note><rest/><duration>4</duration></note></measure></part>' +
    '<part id="P2"><measure number="1"><attributes><divisions>2</divisions></attributes>' +
    '<note><rest/><duration>2</duration></note><note><unpitched/><duration>2</duration></note><note><unpitched/><duration>4</duration></note></measure></part>' +
    '<sound tempo="90"/></score-partwise>';
  const piece = rhythm.parseMusicXml(xml);
  assert.strictEqual(piece.title, "测试谱");
  assert.strictEqual(piece.meter, "4/4");
  assert.strictEqual(piece.parts.length, 2);
  assert.strictEqual(piece.parts[0].instrument, "手鼓");
  assert.strictEqual(piece.parts[0].events.length, 3);
  assert.strictEqual(piece.parts[0].events[0].accent, true);
  assert.strictEqual(piece.parts[0].events[2].rest, true);
  assert.strictEqual(piece.parts[0].events[2].beat, 2);
  assert.strictEqual(piece.parts[1].events[0].rest, true);
  assert.strictEqual(piece.parts[1].events[1].beat, 1);
});

check("拒绝DOCTYPE与损坏输入", function () {
  assert.throws(function () { rhythm.parseMusicXml('<!DOCTYPE x><score-partwise></score-partwise>'); }, /DOCTYPE/);
  assert.throws(function () { rhythm.parseMusicXml('<score-partwise><part-list></part-list></score-partwise>'); }, /声部/);
  assert.throws(function () { rhythm.parseMusicXml(""); }, /为空/);
});

check("节拍网格录入击奏休止重音", function () {
  const part = rhythm.gridToPart({ id: "p1", name: "手鼓", instrument: "手鼓" }, "A x - x | A x - x");
  assert.strictEqual(part.events.length, 8);
  assert.strictEqual(part.events[0].accent, true);
  assert.strictEqual(part.events[2].rest, true);
  assert.strictEqual(part.events[4].beat, 4);
  assert.throws(function () { rhythm.gridToPart({ id: "p1", name: "手鼓", instrument: "手鼓" }, "A Z"); }, /符号/);
});

check("替代编配按规则表给出动作与保留功能", function () {
  const piece = store.defaultData().pieces[0];
  const instruments = store.defaultData().instruments.filter(function (i) { return i.name !== "响板"; });
  const subs = substitute.buildSubstitutions(piece, instruments, piece.goals, substitute.DEFAULT_RULES);
  const claves = subs.find(function (s) { return s.missing === "响板"; });
  assert.ok(claves);
  assert.strictEqual(claves.action, "拍手");
  assert.strictEqual(claves.irreplaceable, false);
  assert.ok(claves.same.length > 0 && claves.lost.length > 0);
});

check("音色辨别目标下金属延音不可替代", function () {
  const piece = store.defaultData().pieces[1];
  const instruments = store.defaultData().instruments.filter(function (i) { return i.name !== "三角铁"; });
  const subs = substitute.buildSubstitutions(piece, instruments, piece.goals, substitute.DEFAULT_RULES);
  assert.strictEqual(subs.length, 1);
  assert.strictEqual(subs[0].irreplaceable, true);
  assert.strictEqual(subs[0].action, "");
  assert.ok(/轮流体验|分站教学/.test(subs[0].advice));
});

function basePlan(overrides) {
  const data = store.defaultData();
  const instruments = data.instruments.filter(function (i) { return ["手鼓", "响板", "沙锤"].indexOf(i.name) >= 0; });
  const piece = data.pieces[0];
  const cls = data.classes[0];
  return rotation.buildPlan(Object.assign({
    classId: cls.id,
    className: cls.name,
    piece: piece,
    students: cls.students,
    instruments: instruments,
    roundSeconds: 180,
    swapSeconds: 30,
    rounds: 4,
    measuresPerRound: 4
  }, overrides || {}), { rules: substitute.DEFAULT_RULES });
}

check("轮换编排满足硬约束并全员轮换", function () {
  const plan = basePlan();
  assert.strictEqual(plan.rounds, 4);
  assert.strictEqual(plan.assignments.length, 160);
  assert.strictEqual(rotation.validatePlan(plan).length, 0);
  assert.strictEqual(plan.conflicts.length, 0);
  for (let r = 1; r <= 4; r++) {
    const list = plan.assignments.filter(function (a) { return a.round === r; });
    assert.strictEqual(list.length, 40);
    const seats = list.filter(function (a) { return a.task === "instrument"; });
    assert.strictEqual(seats.length, 10);
    const keys = new Set(seats.map(function (a) { return a.seat; }));
    assert.strictEqual(keys.size, 10);
    for (const partId of plan.requiredParts) {
      assert.ok(list.some(function (a) { return a.partId === partId && a.action; }), "第" + r + "轮缺少" + partId);
    }
  }
  for (let i = 1; i <= 40; i++) {
    const id = "stu_" + (i < 10 ? "0" + i : i);
    const instrumentRounds = plan.assignments.filter(function (a) { return a.studentId === id && a.task === "instrument"; });
    assert.strictEqual(instrumentRounds.length, 1, id + "器乐轮次");
  }
  assert.strictEqual(plan.swaps.length, 3);
  assert.ok(/乐句结束/.test(plan.swaps[0].policy));
});

check("优先未获得器乐实践机会的学生", function () {
  const experience = {};
  for (let i = 1; i <= 10; i++) {
    experience["stu_" + (i < 10 ? "0" + i : i)] = { total: 3 };
  }
  const plan = basePlan({ experience: experience });
  const round1Instrument = plan.assignments.filter(function (a) { return a.round === 1 && a.task === "instrument"; });
  const fresh = round1Instrument.filter(function (a) { return !experience[a.studentId]; });
  assert.ok(fresh.length >= 8, "第一轮应优先安排未练习学生，实际" + fresh.length);
});

check("连续乐段换位安排在完整演奏结束后", function () {
  const data = store.defaultData();
  const piece = Object.assign({}, data.pieces[0], { continuous: true });
  const plan = basePlan({ piece: piece });
  assert.ok(/完整演奏结束后/.test(plan.swaps[0].policy));
});

check("突发重排保留已完成与锁定席位并局部重排", function () {
  const data = store.defaultData();
  const piece = data.pieces[0];
  const instruments = data.instruments.filter(function (i) { return ["手鼓", "响板", "沙锤"].indexOf(i.name) >= 0; });
  const plan = basePlan();
  plan.completedRounds = [1];
  const lockedBefore = plan.assignments.find(function (a) { return a.round === 2 && a.studentId === "stu_05"; });
  const result = replanLib.replan(plan, {
    absentStudentIds: ["stu_02"],
    disabledInstrumentIds: ["ins_shaker"],
    remainingRounds: 4,
    lockedStudentIds: ["stu_05"]
  }, { rules: substitute.DEFAULT_RULES, students: data.classes[0].students, instruments: instruments, piece: piece });
  const next = result.plan;
  const round1Before = plan.assignments.filter(function (a) { return a.round === 1; });
  const round1After = next.assignments.filter(function (a) { return a.round === 1; });
  assert.deepStrictEqual(round1After, round1Before);
  for (const a of next.assignments) {
    if (a.round === 1) continue;
    assert.notStrictEqual(a.studentId, "stu_02");
    assert.notStrictEqual(a.instrumentId, "ins_shaker");
  }
  const lockedAfter = next.assignments.find(function (a) { return a.round === 2 && a.studentId === "stu_05"; });
  if (lockedBefore && lockedBefore.instrumentId !== "ins_shaker") {
    assert.strictEqual(lockedAfter.action, lockedBefore.action);
  }
  assert.ok(next.replan.changes.length >= 1);
});

check("停用全部器材时列出冲突原因", function () {
  const data = store.defaultData();
  const plan = basePlan();
  const result = replanLib.replan(plan, {
    absentStudentIds: [],
    disabledInstrumentIds: data.instruments.filter(function (i) { return ["手鼓", "响板", "沙锤"].indexOf(i.name) >= 0; }).map(function (i) { return i.id; }),
    remainingRounds: 4
  }, { rules: substitute.DEFAULT_RULES, students: data.classes[0].students, instruments: data.instruments.filter(function (i) { return ["手鼓", "响板", "沙锤"].indexOf(i.name) >= 0; }), piece: data.pieces[0] });
  assert.strictEqual(result.plan.status, "conflict");
  assert.ok(result.conflicts.length >= 1);
});

check("课后确认统计实践时长与待补练乐器", function () {
  const plan = basePlan();
  const result = archive.confirmPlan(plan, { round: 1, defaultStatus: "completed" }, ["手鼓", "响板", "沙锤"]);
  const stats = result.stats;
  const instrumentStudents = plan.assignments.filter(function (a) { return a.round === 1 && a.task === "instrument"; });
  for (const a of instrumentStudents) {
    assert.strictEqual(stats[a.studentId].instrumentSeconds, 180);
    assert.ok(stats[a.studentId].instrumentsTouched.indexOf(a.action) >= 0);
    assert.strictEqual(stats[a.studentId].pendingInstruments.length, 2);
  }
  const bodyStudent = plan.assignments.find(function (a) { return a.round === 1 && a.task === "body"; });
  assert.strictEqual(stats[bodyStudent.studentId].instrumentSeconds, 0);
  assert.strictEqual(stats[bodyStudent.studentId].instrumentsTouched.length, 0);
});

check("缺席与未完成分别记录且不计完成", function () {
  const plan = basePlan();
  const round1 = plan.assignments.filter(function (a) { return a.round === 1; });
  const statuses = {};
  statuses[round1[0].studentId] = "absent";
  statuses[round1[1].studentId] = "incomplete";
  const result = archive.confirmPlan(plan, { round: 1, defaultStatus: "completed", statuses: statuses }, ["手鼓", "响板", "沙锤"]);
  const s0 = result.stats[round1[0].studentId];
  const s1 = result.stats[round1[1].studentId];
  assert.strictEqual(s0.absentRounds.length, 1);
  assert.strictEqual(s0.completedRounds.length, 0);
  assert.strictEqual(s1.incompleteRounds.length, 1);
  assert.strictEqual(s1.instrumentSeconds, 0);
});

check("观察记录与实践机会分开统计", function () {
  const observations = [
    { studentId: "stu_01", stableBeat: true, restEntry: true, ensemble: false },
    { studentId: "stu_01", stableBeat: true, restEntry: false, ensemble: true }
  ];
  const summary = archive.observationSummary(observations);
  assert.strictEqual(summary.stu_01.stableBeat, 2);
  assert.strictEqual(summary.stu_01.restEntry, 1);
  assert.strictEqual(summary.stu_01.ensemble, 1);
  assert.strictEqual(summary.stu_01.total, 2);
});

console.log("passed " + passed);
