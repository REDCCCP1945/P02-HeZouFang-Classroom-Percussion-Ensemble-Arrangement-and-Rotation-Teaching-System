"use strict";

const DEFAULT_RULES = [
  {
    missing: "响板",
    action: "拍手",
    same: "短促击奏与节奏型",
    lost: "木质清脆音色",
    sustain: "short",
    strength: "中",
    difficulty: "低",
    irreplaceableFor: []
  },
  {
    missing: "手鼓",
    action: "拍腿",
    same: "稳定拍与强弱对比",
    lost: "鼓膜共鸣与低频",
    sustain: "medium",
    strength: "强",
    difficulty: "低",
    irreplaceableFor: []
  },
  {
    missing: "沙锤",
    action: "口念节奏（沙-沙）",
    same: "连续细分节奏",
    lost: "砂砾摩擦音色",
    sustain: "short",
    strength: "中",
    difficulty: "低",
    irreplaceableFor: []
  },
  {
    missing: "三角铁",
    action: "拍手",
    same: "击奏位置与节拍",
    lost: "金属长延音与泛音",
    sustain: "long",
    strength: "中",
    difficulty: "低",
    irreplaceableFor: ["音色辨别", "延音", "金属延音"]
  },
  {
    missing: "钹",
    action: "拍手",
    same: "强拍强调",
    lost: "金属撞击延音与扩散感",
    sustain: "long",
    strength: "强",
    difficulty: "低",
    irreplaceableFor: ["音色辨别", "延音", "金属延音"]
  }
];

function goalHasTimbre(goals) {
  return (goals || []).some(function (g) {
    return /音色|延音|音质/.test(String(g));
  });
}

function findRule(rules, missing) {
  return (rules || DEFAULT_RULES).find(function (rule) { return rule.missing === missing; }) || null;
}

const BODY_ACTIONS = ["拍手", "拍腿", "口念节奏"];

function buildSubstitutions(piece, instruments, goals, rules) {
  const available = new Set((instruments || []).filter(function (i) { return i.enabled !== false && i.sets > 0; }).map(function (i) { return i.name; }));
  const result = [];
  for (const part of piece.parts) {
    const hasHit = part.events.some(function (e) { return !e.rest; });
    if (!hasHit) continue;
    if (BODY_ACTIONS.indexOf(part.instrument) >= 0) continue;
    if (available.has(part.instrument)) continue;
    const rule = findRule(rules, part.instrument);
    const timbreGoal = goalHasTimbre(goals);
    if (!rule) {
      result.push({
        partId: part.id,
        partName: part.name,
        missing: part.instrument,
        action: "",
        same: "",
        lost: "",
        irreplaceable: true,
        advice: "缺少" + part.instrument + "且无匹配替代规则，建议补充规则或改为轮流体验"
      });
      continue;
    }
    const irreplaceable = timbreGoal && (rule.irreplaceableFor || []).length > 0;
    result.push({
      partId: part.id,
      partName: part.name,
      missing: part.instrument,
      action: irreplaceable ? "" : rule.action,
      same: rule.same,
      lost: rule.lost,
      sustain: rule.sustain,
      strength: rule.strength,
      difficulty: rule.difficulty,
      irreplaceable: irreplaceable,
      advice: irreplaceable
        ? "教学目标包含音色辨别或延音，本乐器不可替代：建议采用轮流体验或分站教学"
        : "可替代：由" + rule.action + "承担“" + rule.same + "”，无法还原“" + rule.lost + "”，请教师确认"
    });
  }
  return result;
}

module.exports = { DEFAULT_RULES: DEFAULT_RULES, buildSubstitutions: buildSubstitutions, goalHasTimbre: goalHasTimbre, findRule: findRule };
