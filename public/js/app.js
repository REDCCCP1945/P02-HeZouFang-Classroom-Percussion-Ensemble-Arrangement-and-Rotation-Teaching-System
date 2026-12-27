(function () {
  "use strict";

  const state = {
    instruments: [],
    classes: [],
    pieces: [],
    plans: [],
    observations: [],
    currentPlan: null,
    currentRound: 1,
    currentMeasure: 1,
    projection: { playing: false, loop: false, all: false, timer: null, seconds: 0 }
  };

  function $(id) { return document.getElementById(id); }
  function esc(text) {
    return String(text === undefined || text === null ? "" : text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function toast(text) {
    const el = $("toast");
    el.textContent = text;
    el.style.display = "block";
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.style.display = "none"; }, 1800);
  }
  async function api(path, method, body) {
    const res = await fetch(path, {
      method: method || "GET",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ("请求失败:" + res.status));
    return data;
  }
  function msg(id, text, error) {
    const el = $(id);
    if (!el) return;
    el.textContent = text || "";
    el.className = "msg" + (error ? " error" : "");
  }

  function showView(name) {
    document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("active"); });
    const view = $("view-" + name);
    if (view) view.classList.add("active");
    document.querySelectorAll("#nav button").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-view") === name);
    });
    if (name === "archive") loadArchive();
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return (m < 10 ? "0" + m : m) + ":" + (s < 10 ? "0" + s : s);
  }

  async function load() {
    const data = await api("/api/state");
    state.instruments = data.instruments || [];
    state.classes = data.classes || [];
    state.pieces = data.pieces || [];
    state.plans = data.plans || [];
    state.observations = data.observations || [];
    if (!state.currentPlan && state.plans.length) state.currentPlan = state.plans[state.plans.length - 1];
    renderAll();
  }

  function renderAll() {
    renderDashboard();
    renderInstruments();
    renderPieces();
    renderSelects();
    renderProjection();
    renderArchiveList();
  }

  function renderDashboard() {
    const sets = state.instruments.filter(function (i) { return i.enabled !== false; }).reduce(function (s, i) { return s + i.sets; }, 0);
    const students = state.classes.reduce(function (s, c) { return s + c.students.length; }, 0);
    $("dash-cards").innerHTML =
      '<div class="card"><strong>' + sets + '</strong><span>可用器材套数</span></div>' +
      '<div class="card"><strong>' + students + '</strong><span>已录入学生</span></div>' +
      '<div class="card"><strong>' + state.pieces.length + '</strong><span>节奏谱</span></div>' +
      '<div class="card"><strong>' + state.plans.length + '</strong><span>轮换方案</span></div>';
    const p = state.currentPlan;
    if (!p) {
      $("dash-plan").textContent = "尚未生成轮换方案";
      return;
    }
    $("dash-plan").innerHTML = '<p><strong>' + esc(p.pieceTitle) + '</strong> · ' + esc(p.className) + ' · ' + p.rounds + '轮 · 每轮' + p.roundSeconds + '秒 · 换位' + p.swapSeconds + '秒</p>' +
      '<p>全员一轮所需：' + esc(p.capacity.neededText) + '；状态：<span class="badge ' + (p.status === "conflict" ? "bad" : "ok") + '">' + (p.status === "conflict" ? "存在冲突" : "可执行") + '</span></p>' +
      '<p>已完成轮次：' + ((p.completedRounds || []).join("、") || "无") + '</p>';
  }

  function renderInstruments() {
    let html = '<tr><th>名称</th><th>类别</th><th>套数</th><th>鼓槌</th><th>位置</th><th>可移动</th><th>启用</th><th>操作</th></tr>';
    for (const ins of state.instruments) {
      html += '<tr data-id="' + esc(ins.id) + '"><td>' + esc(ins.name) + '</td><td>' + esc(ins.category) + '</td>' +
        '<td><input type="number" min="1" class="ins-sets" value="' + ins.sets + '" style="width:70px"></td>' +
        '<td>' + esc(ins.mallets) + '</td><td>' + esc(ins.position) + '</td><td>' + (ins.movable ? "是" : "否") + '</td>' +
        '<td><input type="checkbox" class="ins-enabled"' + (ins.enabled !== false ? " checked" : "") + '></td>' +
        '<td><button class="ins-save">保存</button></td></tr>';
    }
    $("ins-table").innerHTML = html;
    document.querySelectorAll(".ins-save").forEach(function (btn) {
      btn.onclick = async function () {
        const tr = btn.closest("tr");
        try {
          await api("/api/instruments/" + tr.getAttribute("data-id"), "PUT", {
            sets: Number(tr.querySelector(".ins-sets").value),
            enabled: tr.querySelector(".ins-enabled").checked
          });
          toast("已保存器材");
          await load();
        } catch (e) { msg("ins-msg", e.message, true); }
      };
    });
  }

  function pieceToLines(piece) {
    return piece.parts.map(function (p) {
      const line = p.events.map(function (e) { return e.rest ? "-" : (e.accent ? "A" : "x"); }).join(" ");
      return '<div class="part-line">' + esc(p.name) + '（' + esc(p.instrument) + '）：' + esc(line) + '</div>';
    }).join("");
  }

  function renderPieces() {
    $("piece-list").innerHTML = state.pieces.map(function (p) {
      return '<div class="piece-item" data-id="' + esc(p.id) + '"><strong>' + esc(p.title) + '</strong> ' +
        '<span class="badge">' + esc(p.meter) + '</span><span class="badge">' + p.bpm + ' BPM</span>' +
        '<span class="badge">' + p.parts.length + '声部</span>' +
        '<div>目标：' + esc((p.goals || []).join("、") || "未标注") + '；锁定声部：' + esc((p.lockedParts || []).join("、") || "无") + '</div>' +
        '<div class="piece-preview" style="display:none">' + pieceToLines(p) + '</div></div>';
    }).join("");
    document.querySelectorAll(".piece-item").forEach(function (item) {
      item.onclick = function () {
        const prev = item.querySelector(".piece-preview");
        prev.style.display = prev.style.display === "none" ? "block" : "none";
      };
    });
  }

  function renderSelects() {
    const classOpts = state.classes.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '（' + c.students.length + '人）</option>'; }).join("");
    const pieceOpts = state.pieces.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.title) + '</option>'; }).join("");
    $("rot-class").innerHTML = classOpts;
    $("rot-piece").innerHTML = pieceOpts;
    $("sub-piece").innerHTML = pieceOpts;
  }

  function defaultGridRows() {
    return [
      { name: "手鼓声部", instrument: "手鼓", line: "A x x x | A x x x" },
      { name: "响板声部", instrument: "响板", line: "- x - x | - x - x" },
      { name: "沙锤声部", instrument: "沙锤", line: "x x x x | x x x x" }
    ];
  }
  let gridRows = defaultGridRows();
  function renderGridRows() {
    $("grid-parts").innerHTML = gridRows.map(function (row, index) {
      return '<div class="form-row" data-index="' + index + '">' +
        '<label>声部名称<input class="gp-name" value="' + esc(row.name) + '"></label>' +
        '<label>乐器<input class="gp-ins" value="' + esc(row.instrument) + '"></label>' +
        '<label>节拍网格<input class="gp-line" value="' + esc(row.line) + '" style="width:320px"></label>' +
        '<button class="secondary gp-del">删除</button></div>';
    }).join("");
    document.querySelectorAll(".gp-del").forEach(function (btn) {
      btn.onclick = function () {
        const idx = Number(btn.closest(".form-row").getAttribute("data-index"));
        gridRows.splice(idx, 1);
        renderGridRows();
      };
    });
  }

  function renderProjection() {
    const p = state.currentPlan;
    if (!p) {
      $("proj-title").textContent = "尚未选择方案";
      $("proj-groups").innerHTML = "";
      return;
    }
    $("proj-title").textContent = p.pieceTitle + " · " + p.className;
    $("proj-meta").textContent = " 第" + state.currentRound + "/" + p.rounds + "轮";
    $("proj-round").textContent = "当前轮次：" + state.currentRound;
    $("proj-measure").textContent = "当前小节：" + state.currentMeasure;
    $("proj-timer").textContent = formatTime(state.projection.seconds);
    const round = state.currentRound;
    const changed = new Set();
    if (p.replan && p.replan.changes) {
      p.replan.changes.forEach(function (c) {
        if (c.round === round) c.studentIds.forEach(function (id) { changed.add(id); });
      });
    }
    const list = p.assignments.filter(function (a) { return a.round === round; });
    const groupIds = Array.from(new Set(list.map(function (a) { return a.group; }))).sort(function (a, b) { return a - b; });
    let html = "";
    for (const g of groupIds) {
      const members = list.filter(function (a) { return a.group === g; });
      const isActive = g === round;
      html += '<div class="proj-group' + (isActive ? " active" : "") + '"><h3>第' + g + '组' + (isActive ? "（器乐组）" : "") + '</h3>';
      for (const a of members) {
        const action = a.action || a.task;
        const icon = a.task === "instrument" ? "●" : (a.task === "substitute" ? "◆" : "○");
        html += '<div class="task' + (changed.has(a.studentId) ? " changed" : "") + '"><span>' + icon + ' ' + esc(a.studentName) + ' · ' + esc(a.group + "组") + '</span><span>' + esc(action) + (a.seat ? "（" + esc(a.seat) + "）" : "") + '</span></div>';
      }
      html += '</div>';
    }
    $("proj-groups").innerHTML = html;
    const swap = (p.swaps || []).find(function (s) { return s.afterRound === round; });
    if (swap) {
      const next = p.assignments.filter(function (a) { return a.round === round + 1; });
      const preview = next.slice(0, 6).map(function (a) { return a.studentName + "→" + a.action; }).join("，");
      $("proj-swap").textContent = "换位提示：本小节结束后进入第" + (round + 1) + "轮（" + swap.policy + "）；下一轮任务预览：" + preview + " …";
    } else {
      $("proj-swap").textContent = round >= p.rounds ? "已是最后一轮，完成后可确认本轮并进入课后档案。" : "当前轮次无换位点。";
    }
  }

  function tickProjection() {
    const p = state.currentPlan;
    if (!p || !state.projection.playing) return;
    state.projection.seconds += 1;
    const piece = state.pieces.find(function (x) { return x.id === p.pieceId; });
    const beatSeconds = piece ? 60 / piece.bpm : 0.75;
    const beatsPerMeasure = piece ? Number(String(piece.meter).split("/")[0]) || 4 : 4;
    const measureSeconds = beatSeconds * beatsPerMeasure;
    const measures = Math.max(1, Math.ceil((p.roundSeconds) / measureSeconds));
    if (state.projection.seconds >= measureSeconds) {
      state.projection.seconds = 0;
      state.currentMeasure += 1;
      if (state.projection.loop && state.currentMeasure > 4) state.currentMeasure = 1;
      if (state.currentMeasure > measures) {
        state.currentMeasure = 1;
        if (state.currentRound < p.rounds) {
          state.currentRound += 1;
          renderProjection();
          toast("已进入第" + state.currentRound + "轮");
          return;
        }
        state.projection.playing = false;
      }
    }
    renderProjection();
  }

  function startProjection() {
    if (state.projection.playing) return;
    state.projection.playing = true;
    if (state.projection.timer) clearInterval(state.projection.timer);
    state.projection.timer = setInterval(tickProjection, 1000);
  }
  function pauseProjection() {
    state.projection.playing = false;
    if (state.projection.timer) clearInterval(state.projection.timer);
    state.projection.timer = null;
  }

  function renderArchiveList() {
    const list = state.observations || [];
    $("ob-list").innerHTML = list.length ? '<table class="grid"><tr><th>学生</th><th>稳定拍</th><th>休止后进入</th><th>声部配合</th><th>备注</th></tr>' +
      list.map(function (o) {
        return '<tr><td>' + esc(o.studentName || o.studentId) + '</td><td>' + (o.stableBeat ? "✓" : "") + '</td><td>' + (o.restEntry ? "✓" : "") + '</td><td>' + (o.ensemble ? "✓" : "") + '</td><td>' + esc(o.note) + '</td></tr>';
      }).join("") + '</table>' : '<p class="hint">暂无观察记录</p>';
  }

  async function loadArchive() {
    try {
      const cls = state.classes[0];
      const data = await api("/api/archive" + (cls ? "?classId=" + encodeURIComponent(cls.id) : ""));
      const stats = data.stats || {};
      const keys = Object.keys(stats);
      if (!keys.length) {
        $("ar-stats").innerHTML = '<p class="hint">尚无已确认的课堂记录</p>';
        return;
      }
      let html = '<table class="grid"><tr><th>学生</th><th>器乐时长（秒）</th><th>器乐轮次</th><th>已体验乐器</th><th>承担声部</th><th>待补练乐器</th><th>缺席/未完成轮次</th></tr>';
      for (const k of keys) {
        const s = stats[k];
        html += '<tr><td>' + esc(s.studentName) + '</td><td>' + s.instrumentSeconds + '</td><td>' + s.instrumentRounds + '</td><td>' +
          esc(s.instrumentsTouched.join("、") || "—") + '</td><td>' + esc(s.partsServed.join("、") || "—") + '</td><td>' +
          esc(s.pendingInstruments.join("、") || "—") + '</td><td>' + esc((s.absentRounds.concat(s.incompleteRounds).join("、")) || "—") + '</td></tr>';
      }
      html += '</table>';
      $("ar-stats").innerHTML = html;
    } catch (e) { $("ar-stats").textContent = e.message; }
  }

  function renderRotation(plan) {
    const p = plan;
    state.currentPlan = p;
    state.currentRound = 1;
    state.currentMeasure = 1;
    state.projection.seconds = 0;
    $("rot-summary").innerHTML = '<strong>' + esc(p.pieceTitle) + '</strong> · ' + esc(p.className) + ' · ' + p.rounds + '轮 · 每轮' + p.roundSeconds + '秒 · 换位' + p.swapSeconds + '秒<br>' +
      '全员一轮所需：' + esc(p.capacity.neededText) + (p.capacity.feasible ? '（课时足够）' : '（' + esc(p.capacity.suggestions[0]) + '）') + '<br>' +
      '状态：<span class="badge ' + (p.status === "conflict" ? "bad" : "ok") + '">' + (p.status === "conflict" ? "存在冲突" : "可执行") + '</span>' +
      (p.conflicts && p.conflicts.length ? '<ul>' + p.conflicts.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join("") + '</ul>' : '') +
      (p.substitutions && p.substitutions.length ? '<br>替代编配：' + p.substitutions.map(function (s) { return '<span class="badge ' + (s.irreplaceable ? "bad" : "warn") + '">' + esc(s.missing) + '→' + esc(s.action || "不可替代") + '</span>'; }).join("") : '');
    $("rot-tabs").innerHTML = '<button data-tab="teacher" class="active">教师总表</button><button data-tab="cards">学生分组任务卡</button><button data-tab="handover">器材交接表</button><button data-tab="swaps">换位点</button>';
    document.querySelectorAll("#rot-tabs button").forEach(function (btn) {
      btn.onclick = function () {
        document.querySelectorAll("#rot-tabs button").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        renderRotationTab(p, btn.getAttribute("data-tab"));
      };
    });
    renderRotationTab(p, "teacher");
    renderProjection();
    renderDashboard();
  }

  function renderRotationTab(p, tab) {
    let html = "";
    if (tab === "teacher") {
      for (let r = 1; r <= p.rounds; r++) {
        html += '<h3>第' + r + '轮</h3><table class="grid"><tr><th>组</th><th>学生</th><th>任务</th><th>动作</th><th>声部</th><th>席位</th></tr>';
        p.assignments.filter(function (a) { return a.round === r; }).forEach(function (a) {
          html += '<tr><td>' + a.group + '</td><td>' + esc(a.studentName) + '</td><td>' + (a.task === "instrument" ? "器乐" : (a.task === "substitute" ? "替代" : "声势")) + '</td><td>' + esc(a.action) + '</td><td>' + esc(a.partId || "—") + '</td><td>' + esc(a.seat || "—") + '</td></tr>';
        });
        html += '</table>';
      }
    } else if (tab === "cards") {
      for (let r = 1; r <= p.rounds; r++) {
        html += '<h3>第' + r + '轮任务卡</h3><div class="cards">';
        const groups = Array.from(new Set(p.assignments.filter(function (a) { return a.round === r; }).map(function (a) { return a.group; }))).sort(function (a, b) { return a - b; });
        for (const g of groups) {
          const members = p.assignments.filter(function (a) { return a.round === r && a.group === g; });
          html += '<div class="card"><strong>第' + g + '组</strong><span>' + members.map(function (a) { return esc(a.studentName + "：" + a.action); }).join("；") + '</span></div>';
        }
        html += '</div>';
      }
    } else if (tab === "handover") {
      html += '<table class="grid"><tr><th>轮次</th><th>席位</th><th>器材</th><th>接收学生</th><th>交接时点</th></tr>';
      for (let r = 1; r <= p.rounds; r++) {
        p.assignments.filter(function (a) { return a.round === r && a.task === "instrument"; }).forEach(function (a) {
          html += '<tr><td>' + r + '</td><td>' + esc(a.seat) + '</td><td>' + esc(a.instrumentName) + '</td><td>' + esc(a.studentName) + '</td><td>' + (r < p.rounds ? "第" + r + "轮乐句结束" : "课后归位") + '</td></tr>';
        });
      }
      html += '</table>';
    } else {
      html += '<table class="grid"><tr><th>轮次后</th><th>进入轮次</th><th>预设换位小节</th><th>提前提示</th><th>换位规则</th></tr>';
      (p.swaps || []).forEach(function (s) {
        html += '<tr><td>' + s.afterRound + '</td><td>' + s.nextRound + '</td><td>' + s.atMeasure + '</td><td>' + s.advanceNoticeMeasures + '小节</td><td>' + esc(s.policy) + '</td></tr>';
      });
      html += '</table>';
    }
    $("rot-body").innerHTML = html;
  }

  function bindEvents() {
    document.querySelectorAll("#nav button").forEach(function (b) {
      b.onclick = function () { showView(b.getAttribute("data-view")); };
    });
    $("ins-add").onclick = async function () {
      try {
        await api("/api/instruments", "POST", {
          name: $("ins-name").value,
          category: $("ins-category").value,
          sets: Number($("ins-sets").value),
          mallets: $("ins-mallets").value,
          position: $("ins-position").value,
          movable: $("ins-movable").checked
        });
        $("ins-name").value = "";
        msg("ins-msg", "已新增器材");
        await load();
      } catch (e) { msg("ins-msg", e.message, true); }
    };
    $("xml-import").onclick = async function () {
      try {
        const goals = $("xml-goals").value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
        await api("/api/pieces/import", "POST", { xml: $("xml-text").value, goals: goals });
        msg("xml-msg", "已解析并保存曲谱");
        $("xml-text").value = "";
        await load();
      } catch (e) { msg("xml-msg", e.message, true); }
    };
    $("grid-add-part").onclick = function () {
      gridRows.push({ name: "声部" + (gridRows.length + 1), instrument: "拍手", line: "A - x - | A - x -" });
      renderGridRows();
    };
    $("grid-save").onclick = async function () {
      try {
        const rows = Array.from(document.querySelectorAll("#grid-parts .form-row")).map(function (row) {
          return { name: row.querySelector(".gp-name").value, instrument: row.querySelector(".gp-ins").value, line: row.querySelector(".gp-line").value };
        });
        const goals = $("grid-goals").value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
        await api("/api/pieces/grid", "POST", {
          title: $("grid-title").value,
          meter: $("grid-meter").value,
          bpm: Number($("grid-bpm").value),
          goals: goals,
          parts: rows
        });
        msg("grid-msg", "已保存网格曲谱");
        await load();
      } catch (e) { msg("grid-msg", e.message, true); }
    };
    $("cap-run").onclick = async function () {
      try {
        const r = await api("/api/capacity", "POST", {
          studentCount: Number($("cap-students").value),
          sets: Number($("cap-sets").value),
          roundSeconds: Number($("cap-round").value),
          swapSeconds: Number($("cap-swap").value),
          lessonMinutes: $("cap-lesson").value === "" ? null : Number($("cap-lesson").value)
        });
        $("cap-result").innerHTML = '<p>轮次：<strong>' + r.rounds + '</strong>；全员一轮所需：<strong>' + r.neededText + '</strong>（' + r.neededSeconds + '秒）；每轮器乐席位：' + r.seatsPerRound + '；可提供器乐实践人次：' + r.practicalSeats + '</p>' +
          '<p>课时判断：<span class="badge ' + (r.feasible ? "ok" : "bad") + '">' + (r.feasible ? "课时足够" : "课时不足，缺少" + r.shortfallText) + '</span></p>' +
          (r.suggestions.length ? '<ul>' + r.suggestions.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join("") + '</ul>' : '');
      } catch (e) { $("cap-result").textContent = e.message; }
    };
    $("sub-run").onclick = async function () {
      try {
        const goalsRaw = $("sub-goals").value.trim();
        const body = { pieceId: $("sub-piece").value };
        if (goalsRaw) body.goals = goalsRaw.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
        const r = await api("/api/substitutions", "POST", body);
        if (!r.substitutions.length) {
          $("sub-result").innerHTML = '<p class="hint">当前器材齐全，无需替代。</p>';
          return;
        }
        $("sub-result").innerHTML = '<table class="grid"><tr><th>声部</th><th>缺失乐器</th><th>替代动作</th><th>保留节奏功能</th><th>无法还原音色</th><th>是否可替代</th><th>建议</th></tr>' +
          r.substitutions.map(function (s) {
            return '<tr><td>' + esc(s.partName) + '</td><td>' + esc(s.missing) + '</td><td>' + esc(s.action || "—") + '</td><td>' + esc(s.same) + '</td><td>' + esc(s.lost) + '</td><td>' +
              (s.irreplaceable ? '<span class="badge bad">不可替代</span>' : '<span class="badge ok">可替代</span>') + '</td><td>' + esc(s.advice) + '</td></tr>';
          }).join("") + '</table>';
      } catch (e) { $("sub-result").textContent = e.message; }
    };
    $("rot-run").onclick = async function () {
      try {
        const plan = await api("/api/plans", "POST", {
          classId: $("rot-class").value,
          pieceId: $("rot-piece").value,
          roundSeconds: Number($("rot-round").value),
          swapSeconds: Number($("rot-swap").value),
          lessonMinutes: $("rot-lesson").value === "" ? null : Number($("rot-lesson").value),
          rounds: $("rot-rounds").value === "" ? undefined : Number($("rot-rounds").value)
        });
        renderRotation(plan);
        $("re-rounds").value = plan.rounds;
        toast("已生成轮换表");
      } catch (e) { $("rot-summary").textContent = e.message; }
    };
    $("proj-play").onclick = startProjection;
    $("proj-pause").onclick = pauseProjection;
    $("proj-loop").onclick = function () { state.projection.loop = !state.projection.loop; toast(state.projection.loop ? "片段循环已开启" : "片段循环已关闭"); };
    $("proj-all").onclick = function () { state.projection.all = !state.projection.all; toast(state.projection.all ? "全班合奏模式" : "分组模式"); };
    $("proj-confirm").onclick = function () {
      const p = state.currentPlan;
      if (!p) return;
      if (state.currentRound >= p.rounds) { toast("已是最后一轮"); return; }
      state.currentRound += 1;
      state.currentMeasure = 1;
      state.projection.seconds = 0;
      renderProjection();
      toast("已切换到第" + state.currentRound + "轮");
    };
    $("re-run").onclick = async function () {
      const p = state.currentPlan;
      if (!p) { $("re-result").textContent = "请先生成轮换方案"; return; }
      try {
        const splitIds = function (v) { return v.split(/[,，\s]+/).map(function (s) { return s.trim(); }).filter(Boolean); };
        const r = await api("/api/plans/" + encodeURIComponent(p.id) + "/replan", "POST", {
          absentStudentIds: splitIds($("re-absent").value),
          disabledInstrumentIds: splitIds($("re-disabled").value),
          remainingRounds: Number($("re-rounds").value || p.rounds),
          lockedStudentIds: splitIds($("re-locked").value)
        });
        state.currentPlan = r.plan;
        const changes = (r.plan.replan && r.plan.replan.changes) || [];
        $("re-result").innerHTML = '<p>状态：<span class="badge ' + (r.plan.status === "conflict" ? "bad" : "ok") + '">' + (r.plan.status === "conflict" ? "存在冲突" : "已局部重排") + '</span> 已完成轮次保留：' + esc(((r.plan.completedRounds || []).join("、")) || "无") + '</p>' +
          (changes.length ? '<p>变化组别：' + changes.map(function (c) { return '第' + c.round + '轮 第' + c.groups.join("、") + '组'; }).join("；") + '</p>' : '<p class="hint">无变化组别</p>') +
          ((r.conflicts || []).length ? '<ul>' + r.conflicts.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join("") + '</ul>' : '');
        renderRotation(r.plan);
      } catch (e) { $("re-result").textContent = e.message; }
    };
    $("ar-confirm").onclick = async function () {
      const p = state.currentPlan;
      if (!p) { msg("ar-msg", "请先生成轮换方案", true); return; }
      try {
        const r = await api("/api/plans/" + encodeURIComponent(p.id) + "/confirm", "POST", {
          round: Number($("ar-round").value),
          defaultStatus: $("ar-default").value
        });
        state.currentPlan = r.plan;
        msg("ar-msg", "已确认第" + $("ar-round").value + "轮");
        await loadArchive();
        renderProjection();
      } catch (e) { msg("ar-msg", e.message, true); }
    };
    $("ob-add").onclick = async function () {
      try {
        const cls = state.classes[0];
        const plan = state.currentPlan;
        let studentName = $("ob-student").value;
        if (plan) {
          const hit = plan.assignments.find(function (a) { return a.studentId === $("ob-student").value; });
          if (hit) studentName = hit.studentName;
        }
        await api("/api/observations", "POST", {
          studentId: $("ob-student").value,
          studentName: studentName,
          classId: cls ? cls.id : "",
          stableBeat: $("ob-stable").checked,
          restEntry: $("ob-rest").checked,
          ensemble: $("ob-ensemble").checked,
          note: $("ob-note").value
        });
        $("ob-note").value = "";
        toast("已记录观察");
        await load();
      } catch (e) { msg("ar-msg", e.message, true); }
    };
  }

  bindEvents();
  renderGridRows();
  load().catch(function (e) { toast("加载失败：" + e.message); });
})();
