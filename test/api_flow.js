"use strict";

const assert = require("assert");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const PORT = 4197;
const BASE = "http://127.0.0.1:" + PORT;
const DATA = path.join(__dirname, "..", "data", "db.json");

async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method: method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  if (!res.ok) throw new Error(method + " " + p + " -> " + res.status + " " + (data.error || ""));
  return data;
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function main() {
  if (fs.existsSync(DATA)) fs.unlinkSync(DATA);
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: Object.assign({}, process.env, { PORT: String(PORT) }),
    stdio: "ignore"
  });
  let passed = 0;
  try {
    for (let i = 0; i < 40; i++) {
      try { await req("GET", "/api/health"); break; } catch (e) { await sleep(150); }
    }
    const health = await req("GET", "/api/health");
    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.version, "V1.0");
    passed++;

    const state = await req("GET", "/api/state");
    assert.strictEqual(state.instruments.length, 5);
    assert.strictEqual(state.classes[0].students.length, 40);
    assert.strictEqual(state.pieces.length, 2);
    passed++;

    const cap = await req("POST", "/api/capacity", { studentCount: 40, sets: 10, roundSeconds: 180, swapSeconds: 30 });
    assert.strictEqual(cap.neededText, "13分30秒");
    passed++;

    const added = await req("POST", "/api/instruments", { name: "铃鼓", category: "skin", sets: 2, mallets: "2副", position: "器材柜D", movable: true });
    assert.strictEqual(added.sets, 2);
    passed++;

    const piece = await req("POST", "/api/pieces/grid", {
      title: "四拍稳定拍",
      meter: "4/4",
      bpm: 80,
      goals: ["稳定拍", "休止后进入"],
      parts: [
        { name: "手鼓声部", instrument: "手鼓", line: "A x x x | A x x x" },
        { name: "响板声部", instrument: "响板", line: "- x - x | - x - x" }
      ]
    });
    assert.strictEqual(piece.parts.length, 2);
    passed++;

    const xml = '<score-partwise><work><work-title>导入测试</work-title></work><part-list><score-part id="P1"><part-name>手鼓</part-name></score-part></part-list>' +
      '<part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' +
      '<note><unpitched/><duration>2</duration><notations><articulations><accent/></articulations></notations></note>' +
      '<note><unpitched/><duration>2</duration></note><note><rest/><duration>4</duration></note></measure></part></score-partwise>';
    const imported = await req("POST", "/api/pieces/import", { xml: xml, goals: ["稳定拍"] });
    assert.strictEqual(imported.title, "导入测试");
    assert.strictEqual(imported.parts[0].events.length, 3);
    passed++;

    const bad = await fetch(BASE + "/api/pieces/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ xml: "<!DOCTYPE x><score-partwise></score-partwise>" }) });
    assert.strictEqual(bad.status, 400);
    passed++;

    const subs = await req("POST", "/api/substitutions", { pieceId: "pc_triangle" });
    assert.strictEqual(subs.substitutions.length, 0);
    passed++;

    const plan = await req("POST", "/api/plans", { classId: "cls_401", pieceId: "pc_steady", roundSeconds: 180, swapSeconds: 30, lessonMinutes: 15 });
    assert.strictEqual(plan.rounds, 3);
    assert.strictEqual(plan.assignments.length, 120);
    assert.strictEqual(plan.status, "ready");
    passed++;

    const confirmed = await req("POST", "/api/plans/" + plan.id + "/confirm", { round: 1, defaultStatus: "completed" });
    assert.strictEqual(confirmed.plan.completedRounds.length, 1);
    assert.ok(Object.keys(confirmed.stats).length === 40);
    passed++;

    const replanned = await req("POST", "/api/plans/" + plan.id + "/replan", { absentStudentIds: ["stu_02"], disabledInstrumentIds: ["ins_shaker"], remainingRounds: 3, lockedStudentIds: ["stu_05"] });
    assert.strictEqual(replanned.plan.status, "ready");
    assert.ok(replanned.plan.replan.changes.length >= 1);
    const round1 = replanned.plan.assignments.filter(function (a) { return a.round === 1; });
    assert.strictEqual(round1.length, 40);
    passed++;

    await req("POST", "/api/observations", { studentId: "stu_01", studentName: "学生01", classId: "cls_401", stableBeat: true, restEntry: true, ensemble: false, note: "稳定拍良好" });
    const archive = await req("GET", "/api/archive?classId=cls_401");
    assert.ok(archive.observations.length === 1);
    assert.ok(archive.observationSummary.stu_01.stableBeat === 1);
    passed++;

    const html = await fetch(BASE + "/").then(function (r) { return r.text(); });
    assert.ok(html.indexOf("合奏坊") >= 0);
    const js = await fetch(BASE + "/js/app.js").then(function (r) { return r.text(); });
    assert.ok(js.indexOf("renderRotation") >= 0);
    passed++;

    console.log("api flow passed " + passed);
  } finally {
    child.kill();
    await sleep(200);
    if (fs.existsSync(DATA)) fs.unlinkSync(DATA);
  }
}

main().catch(function (e) { console.error("FAIL", e.message); process.exitCode = 1; });
