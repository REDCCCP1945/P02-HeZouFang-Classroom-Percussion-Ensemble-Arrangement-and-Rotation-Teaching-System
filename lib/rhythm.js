"use strict";

function stripTags(text) {
  return String(text).replace(/<[^>]*>/g, "").trim();
}

function parseAttributes(block) {
  const divisions = /<divisions>\s*(\d+)\s*<\/divisions>/.exec(block);
  const beats = /<beats>\s*(\d+)\s*<\/beats>/.exec(block);
  const beatType = /<beat-type>\s*(\d+)\s*<\/beat-type>/.exec(block);
  return {
    divisions: divisions ? parseInt(divisions[1], 10) : null,
    beats: beats ? parseInt(beats[1], 10) : null,
    beatType: beatType ? parseInt(beatType[1], 10) : null
  };
}

function parseMusicXml(xml) {
  if (typeof xml !== "string" || !xml.trim()) throw new Error("谱面内容为空");
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) throw new Error("拒绝DOCTYPE或ENTITY声明");
  if (!/<score-partwise[\s>]/.test(xml)) throw new Error("仅支持score-partwise文档");
  const partNames = {};
  const partListMatch = /<part-list>([\s\S]*?)<\/part-list>/.exec(xml);
  if (partListMatch) {
    const re = /<score-part[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/score-part>/g;
    let m;
    while ((m = re.exec(partListMatch[1])) !== null) {
      const name = /<part-name>([\s\S]*?)<\/part-name>/.exec(m[2]);
      partNames[m[1]] = name ? stripTags(name[1]) : m[1];
    }
  }
  const titleMatch = /<work-title>([\s\S]*?)<\/work-title>/.exec(xml) || /<movement-title>([\s\S]*?)<\/movement-title>/.exec(xml);
  const title = titleMatch ? stripTags(titleMatch[1]) : "未命名节奏谱";
  let meter = "4/4";
  let bpm = 80;
  const parts = [];
  const partRe = /<part[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/part>/g;
  let pm;
  while ((pm = partRe.exec(xml)) !== null) {
    const partId = pm[1];
    const body = pm[2];
    const measureRe = /<measure[^>]*number="([^"]+)"[^>]*>([\s\S]*?)<\/measure>/g;
    let mm;
    let divisions = 1;
    let beatCursor = 0;
    const events = [];
    while ((mm = measureRe.exec(body)) !== null) {
      const measureBody = mm[2];
      const attrMatch = /<attributes>([\s\S]*?)<\/attributes>/.exec(measureBody);
      if (attrMatch) {
        const a = parseAttributes(attrMatch[1]);
        if (a.divisions) divisions = a.divisions;
        if (a.beats && a.beatType) meter = a.beats + "/" + a.beatType;
      }
      const sound = /<sound[^>]*tempo="([\d.]+)"/.exec(measureBody);
      if (sound) bpm = Math.round(parseFloat(sound[1]));
      const directionTempo = /<metronome>[\s\S]*?<per-minute>([\d.]+)<\/per-minute>[\s\S]*?<\/metronome>/.exec(measureBody);
      if (directionTempo) bpm = Math.round(parseFloat(directionTempo[1]));
      const tokenRe = /<note>([\s\S]*?)<\/note>|<backup>([\s\S]*?)<\/backup>|<forward>([\s\S]*?)<\/forward>/g;
      let tm;
      while ((tm = tokenRe.exec(measureBody)) !== null) {
        if (tm[1] !== undefined) {
          const note = tm[1];
          if (/<grace\/>/.test(note)) continue;
          const durMatch = /<duration>\s*(\d+)\s*<\/duration>/.exec(note);
          const duration = durMatch ? parseInt(durMatch[1], 10) : 0;
          if (duration <= 0) continue;
          const isChord = /<chord\/>/.test(note);
          const isRest = /<rest\s*\/>|<rest>/.test(note);
          const accent = /<accent\s*\/>/.test(note);
          const quarter = duration / divisions;
          if (!isChord) {
            events.push({ beat: Number(beatCursor.toFixed(4)), duration: Number(quarter.toFixed(4)), rest: isRest, accent: accent && !isRest });
            beatCursor += quarter;
          } else if (events.length > 0) {
            events[events.length - 1].accent = events[events.length - 1].accent || (accent && !isRest);
          }
        } else if (tm[2] !== undefined) {
          const d = /<duration>\s*(\d+)\s*<\/duration>/.exec(tm[2]);
          if (d) beatCursor = Math.max(0, beatCursor - parseInt(d[1], 10) / divisions);
        } else if (tm[3] !== undefined) {
          const d = /<duration>\s*(\d+)\s*<\/duration>/.exec(tm[3]);
          if (d) beatCursor += parseInt(d[1], 10) / divisions;
        }
      }
    }
    if (events.length === 0) throw new Error("声部" + partId + "没有有效音符");
    parts.push({
      id: partId,
      name: partNames[partId] || partId,
      instrument: partNames[partId] || partId,
      events: events
    });
  }
  if (parts.length === 0) throw new Error("谱面缺少声部");
  return { title: title, meter: meter, bpm: bpm, parts: parts };
}

const GRID_SYMBOLS = { X: "hit", x: "hit", A: "accent", a: "accent", "-": "rest", ".": "rest", "_": "rest", "|": "bar" };

function parseGridLine(line) {
  const tokens = [];
  for (const ch of String(line).trim()) {
    if (/\s/.test(ch)) continue;
    const kind = GRID_SYMBOLS[ch];
    if (!kind) throw new Error("网格符号不合法：" + ch);
    if (kind === "bar") {
      tokens.push({ bar: true });
    } else if (kind === "rest") {
      tokens.push({ rest: true, accent: false });
    } else {
      tokens.push({ rest: false, accent: kind === "accent" });
    }
  }
  return tokens;
}

function gridToPart(part, line) {
  const tokens = parseGridLine(line);
  const events = [];
  let index = 0;
  for (const token of tokens) {
    if (token.bar) continue;
    events.push({ beat: index, duration: 1, rest: token.rest, accent: token.accent });
    index += 1;
  }
  if (events.length === 0) throw new Error("声部" + part.id + "网格为空");
  return { id: part.id, name: part.name, instrument: part.instrument, events: events };
}

function beatLength(events) {
  let max = 0;
  for (const e of events) {
    if (e.rest) continue;
    const end = e.beat + (e.duration || 1);
    if (end > max) max = end;
  }
  return max;
}

function requiredParts(piece) {
  const locked = new Set(piece.lockedParts || []);
  return piece.parts.filter(function (part) {
    const hasHit = part.events.some(function (e) { return !e.rest; });
    return hasHit && (locked.has(part.id) || part.events.some(function (e) { return !e.rest; }));
  }).map(function (part) { return part.id; });
}

function validatePiece(piece) {
  if (!piece || !piece.title || !piece.meter || !piece.bpm) throw new Error("节奏谱缺少标题、拍号或速度");
  if (!Array.isArray(piece.parts) || piece.parts.length === 0) throw new Error("节奏谱至少需要一个声部");
  const ids = new Set();
  for (const part of piece.parts) {
    if (!part.id || ids.has(part.id)) throw new Error("声部编号重复或为空");
    ids.add(part.id);
    if (!Array.isArray(part.events) || part.events.length === 0) throw new Error("声部" + part.id + "缺少事件");
  }
  const locked = piece.lockedParts || [];
  for (const id of locked) {
    if (!ids.has(id)) throw new Error("锁定声部不存在：" + id);
  }
  return true;
}

module.exports = {
  parseMusicXml: parseMusicXml,
  gridToPart: gridToPart,
  requiredParts: requiredParts,
  validatePiece: validatePiece,
  beatLength: beatLength
};
