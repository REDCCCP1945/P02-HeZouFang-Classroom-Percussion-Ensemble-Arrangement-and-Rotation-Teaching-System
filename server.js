"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const store = require("./lib/store");
const { computeCapacity } = require("./lib/capacity");
const rhythm = require("./lib/rhythm");
const substitute = require("./lib/substitute");
const rotation = require("./lib/rotation");
const replanLib = require("./lib/replan");
const archive = require("./lib/archive");

const PORT = Number(process.env.PORT || 4107);
const PUBLIC_DIR = path.join(__dirname, "public");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    let chunks = [];
    let size = 0;
    req.on("data", function (c) {
      size += c.length;
      if (size > 4 * 1024 * 1024) {
        reject(new Error("请求体超过4MiB"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", function () {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error("JSON格式错误"));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel = pathname === "/" ? "/index.html" : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  res.end(fs.readFileSync(file));
}

function context(db, piece) {
  return {
    rules: substitute.DEFAULT_RULES,
    students: [],
    instruments: db.instruments,
    piece: piece
  };
}

async function handleApi(req, res, pathname, method) {
  const db = store.load();
  if (method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, name: "合奏坊", version: "V1.0", port: PORT });
  }
  if (method === "GET" && pathname === "/api/state") {
    return sendJson(res, 200, db);
  }
  if (method === "POST" && pathname === "/api/capacity") {
    const body = await readBody(req);
    return sendJson(res, 200, computeCapacity(body));
  }
  if (method === "POST" && pathname === "/api/instruments") {
    const body = await readBody(req);
    if (!body.name || !String(body.name).trim()) throw new Error("器材名称不能为空");
    if (!Number.isInteger(body.sets) || body.sets <= 0) throw new Error("套数必须为正整数");
    if (db.instruments.some(function (i) { return i.name === body.name; })) throw new Error("器材名称已存在");
    const item = {
      id: store.nextId("ins", db.instruments),
      name: String(body.name).trim(),
      category: body.category || "skin",
      sets: body.sets,
      mallets: body.mallets || "",
      position: body.position || "",
      movable: body.movable !== false,
      enabled: body.enabled !== false
    };
    db.instruments.push(item);
    store.save(db);
    return sendJson(res, 200, item);
  }
  const insMatch = /^\/api\/instruments\/([^/]+)$/.exec(pathname);
  if (insMatch && (method === "PUT" || method === "DELETE")) {
    const item = db.instruments.find(function (i) { return i.id === insMatch[1]; });
    if (!item) return sendJson(res, 404, { error: "器材不存在" });
    if (method === "DELETE") {
      item.enabled = false;
    } else {
      const body = await readBody(req);
      if (body.name !== undefined) {
        if (!String(body.name).trim()) throw new Error("器材名称不能为空");
        if (db.instruments.some(function (i) { return i.id !== item.id && i.name === body.name; })) throw new Error("器材名称已存在");
        item.name = String(body.name).trim();
      }
      if (body.sets !== undefined) {
        if (!Number.isInteger(body.sets) || body.sets <= 0) throw new Error("套数必须为正整数");
        item.sets = body.sets;
      }
      if (body.category !== undefined) item.category = body.category;
      if (body.mallets !== undefined) item.mallets = body.mallets;
      if (body.position !== undefined) item.position = body.position;
      if (body.movable !== undefined) item.movable = !!body.movable;
      if (body.enabled !== undefined) item.enabled = !!body.enabled;
    }
    store.save(db);
    return sendJson(res, 200, item);
  }
  if (method === "POST" && pathname === "/api/classes") {
    const body = await readBody(req);
    if (!body.name || !String(body.name).trim()) throw new Error("班级名称不能为空");
    const lines = String(body.studentsText || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines.length === 0) throw new Error("学生名单不能为空");
    if (lines.length > 80) throw new Error("班级人数不能超过80");
    const students = lines.map(function (line, index) {
      const no = index + 1 < 10 ? "0" + (index + 1) : String(index + 1);
      return { id: "stu_" + no, name: line, fixedSeat: false, note: "" };
    });
    const cls = { id: store.nextId("cls", db.classes), name: String(body.name).trim(), students: students };
    db.classes.push(cls);
    store.save(db);
    return sendJson(res, 200, cls);
  }
  if (method === "POST" && pathname === "/api/pieces/import") {
    const body = await readBody(req);
    const parsed = rhythm.parseMusicXml(body.xml || "");
    parsed.id = store.nextId("pc", db.pieces);
    parsed.goals = Array.isArray(body.goals) ? body.goals : [];
    parsed.lockedParts = Array.isArray(body.lockedParts) ? body.lockedParts : [];
    parsed.continuous = !!body.continuous;
    rhythm.validatePiece(parsed);
    db.pieces.push(parsed);
    store.save(db);
    return sendJson(res, 200, parsed);
  }
  if (method === "POST" && pathname === "/api/pieces/grid") {
    const body = await readBody(req);
    if (!body.title || !String(body.title).trim()) throw new Error("标题不能为空");
    if (!body.meter || !/^\d+\/\d+$/.test(body.meter)) throw new Error("拍号格式应为如4/4");
    if (!Number.isInteger(body.bpm) || body.bpm <= 0) throw new Error("BPM必须为正整数");
    if (!Array.isArray(body.parts) || body.parts.length === 0) throw new Error("至少需要一个声部");
    const parts = body.parts.map(function (p, index) {
      if (!p.name || !String(p.name).trim()) throw new Error("声部名称不能为空");
      return rhythm.gridToPart({
        id: p.id || ("p" + (index + 1)),
        name: String(p.name).trim(),
        instrument: String(p.instrument || p.name).trim()
      }, p.line || "");
    });
    const piece = {
      id: store.nextId("pc", db.pieces),
      title: String(body.title).trim(),
      meter: body.meter,
      bpm: body.bpm,
      goals: Array.isArray(body.goals) ? body.goals : [],
      lockedParts: Array.isArray(body.lockedParts) ? body.lockedParts : [],
      continuous: !!body.continuous,
      parts: parts
    };
    rhythm.validatePiece(piece);
    db.pieces.push(piece);
    store.save(db);
    return sendJson(res, 200, piece);
  }
  if (method === "POST" && pathname === "/api/substitutions") {
    const body = await readBody(req);
    const piece = db.pieces.find(function (p) { return p.id === body.pieceId; });
    if (!piece) return sendJson(res, 404, { error: "曲谱不存在" });
    const goals = Array.isArray(body.goals) ? body.goals : (piece.goals || []);
    return sendJson(res, 200, {
      goals: goals,
      substitutions: substitute.buildSubstitutions(piece, db.instruments, goals, substitute.DEFAULT_RULES)
    });
  }
  if (method === "POST" && pathname === "/api/plans") {
    const body = await readBody(req);
    const cls = db.classes.find(function (c) { return c.id === body.classId; });
    if (!cls) return sendJson(res, 404, { error: "班级不存在" });
    const piece = db.pieces.find(function (p) { return p.id === body.pieceId; });
    if (!piece) return sendJson(res, 404, { error: "曲谱不存在" });
    const plan = rotation.buildPlan({
      classId: cls.id,
      className: cls.name,
      piece: piece,
      students: cls.students,
      instruments: db.instruments,
      roundSeconds: Number(body.roundSeconds || 180),
      swapSeconds: Number(body.swapSeconds || 30),
      lessonMinutes: body.lessonMinutes === undefined || body.lessonMinutes === null || body.lessonMinutes === "" ? null : Number(body.lessonMinutes),
      rounds: body.rounds ? Number(body.rounds) : undefined,
      absentStudentIds: body.absentStudentIds || [],
      experience: body.experience || {},
      measuresPerRound: Number(body.measuresPerRound || 4)
    }, context(db, piece));
    const problems = rotation.validatePlan(plan);
    if (problems.length && !plan.conflicts.length) {
      plan.conflicts = problems;
      plan.status = "conflict";
    }
    db.plans = (db.plans || []).filter(function (p) { return p.id !== plan.id; });
    db.plans.push(plan);
    store.save(db);
    return sendJson(res, 200, plan);
  }
  if (method === "GET" && pathname === "/api/plans") {
    return sendJson(res, 200, db.plans || []);
  }
  const replanMatch = /^\/api\/plans\/([^/]+)\/replan$/.exec(pathname);
  if (replanMatch && method === "POST") {
    const body = await readBody(req);
    const idx = (db.plans || []).findIndex(function (p) { return p.id === replanMatch[1]; });
    if (idx < 0) return sendJson(res, 404, { error: "方案不存在" });
    const plan = db.plans[idx];
    const cls = db.classes.find(function (c) { return c.id === plan.classId; });
    const piece = db.pieces.find(function (p) { return p.id === plan.pieceId; });
    if (!cls || !piece) return sendJson(res, 404, { error: "班级或曲谱不存在" });
    const result = replanLib.replan(plan, {
      absentStudentIds: body.absentStudentIds || [],
      disabledInstrumentIds: body.disabledInstrumentIds || [],
      remainingRounds: body.remainingRounds === undefined ? plan.rounds : Number(body.remainingRounds),
      lockedStudentIds: body.lockedStudentIds || [],
      experience: body.experience || {}
    }, { rules: substitute.DEFAULT_RULES, students: cls.students, instruments: db.instruments, piece: piece });
    db.plans[idx] = result.plan;
    store.save(db);
    return sendJson(res, 200, result);
  }
  const confirmMatch = /^\/api\/plans\/([^/]+)\/confirm$/.exec(pathname);
  if (confirmMatch && method === "POST") {
    const body = await readBody(req);
    const idx = (db.plans || []).findIndex(function (p) { return p.id === confirmMatch[1]; });
    if (idx < 0) return sendJson(res, 404, { error: "方案不存在" });
    const plan = db.plans[idx];
    const result = archive.confirmPlan(plan, body, db.instruments.filter(function (i) { return i.enabled !== false; }).map(function (i) { return i.name; }));
    db.plans[idx] = result.plan;
    store.save(db);
    return sendJson(res, 200, result);
  }
  if (method === "POST" && pathname === "/api/observations") {
    const body = await readBody(req);
    if (!body.studentId) throw new Error("缺少学生");
    const item = {
      id: store.nextId("obs", db.observations || []),
      studentId: body.studentId,
      studentName: body.studentName || "",
      classId: body.classId || "",
      stableBeat: !!body.stableBeat,
      restEntry: !!body.restEntry,
      ensemble: !!body.ensemble,
      note: body.note || "",
      at: new Date().toISOString()
    };
    db.observations = db.observations || [];
    db.observations.push(item);
    store.save(db);
    return sendJson(res, 200, item);
  }
  if (method === "GET" && pathname.startsWith("/api/archive")) {
    const url = new URL(req.url, "http://127.0.0.1");
    const classId = url.searchParams.get("classId");
    const plan = (db.plans || []).filter(function (p) { return !classId || p.classId === classId; }).slice(-1)[0] || null;
    const instrumentNames = db.instruments.filter(function (i) { return i.enabled !== false; }).map(function (i) { return i.name; });
    const stats = plan ? archive.buildStats(plan, instrumentNames) : {};
    const observations = (db.observations || []).filter(function (o) { return !classId || o.classId === classId; });
    return sendJson(res, 200, { planId: plan ? plan.id : null, stats: stats, observations: observations, observationSummary: archive.observationSummary(observations) });
  }
  return sendJson(res, 404, { error: "接口不存在" });
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url.pathname, req.method).catch(function (err) {
      sendJson(res, 400, { error: err.message || String(err) });
    });
    return;
  }
  serveStatic(req, res, url.pathname);
});

if (require.main === module) {
  server.listen(PORT, "127.0.0.1", function () {
    console.log("合奏坊 V1.0 http://127.0.0.1:" + PORT);
  });
}

module.exports = { server: server, handleApi: handleApi };
