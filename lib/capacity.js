"use strict";

function positiveInt(value, name) {
  if (!Number.isInteger(value) || value <= 0) throw new Error(name + "必须为正整数");
  return value;
}

function nonNegativeInt(value, name) {
  if (!Number.isInteger(value) || value < 0) throw new Error(name + "必须为非负整数");
  return value;
}

function formatSeconds(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m + "分" + (s < 10 ? "0" + s : s) + "秒";
}

function computeCapacity(input) {
  const studentCount = positiveInt(input.studentCount, "到课人数");
  const sets = positiveInt(input.sets, "可用套数");
  const roundSeconds = positiveInt(input.roundSeconds, "每轮时长");
  const swapSeconds = nonNegativeInt(input.swapSeconds, "换位时间");
  const lessonMinutes = input.lessonMinutes === undefined || input.lessonMinutes === null
    ? null : positiveInt(input.lessonMinutes, "课时分钟");
  const rounds = Math.ceil(studentCount / sets);
  const neededSeconds = rounds * roundSeconds + (rounds - 1) * swapSeconds;
  const lessonSeconds = lessonMinutes === null ? null : lessonMinutes * 60;
  const shortfallSeconds = lessonSeconds === null ? 0 : Math.max(0, neededSeconds - lessonSeconds);
  const feasible = lessonSeconds === null ? true : shortfallSeconds === 0;
  const seatsPerRound = Math.min(studentCount, sets);
  const practicalSeats = seatsPerRound * rounds;
  const suggestions = [];
  if (!feasible) {
    const extraMinutes = Math.ceil(shortfallSeconds / 60);
    suggestions.push("课时不足：至少还差" + formatSeconds(shortfallSeconds) + "（约" + extraMinutes + "分钟）");
    const maxRoundsInLesson = Math.max(0, Math.floor((lessonSeconds + swapSeconds) / (roundSeconds + swapSeconds)));
    suggestions.push("可将轮次调整为" + maxRoundsInLesson + "轮，或把剩余轮次安排到下一课次");
    suggestions.push("若增加器材套数，可减少轮次与总时长");
  }
  return {
    studentCount: studentCount,
    sets: sets,
    rounds: rounds,
    roundSeconds: roundSeconds,
    swapSeconds: swapSeconds,
    lessonMinutes: lessonMinutes,
    neededSeconds: neededSeconds,
    neededText: formatSeconds(neededSeconds),
    lessonSeconds: lessonSeconds,
    shortfallSeconds: shortfallSeconds,
    shortfallText: formatSeconds(shortfallSeconds),
    feasible: feasible,
    seatsPerRound: seatsPerRound,
    practicalSeats: practicalSeats,
    suggestions: suggestions
  };
}

module.exports = { computeCapacity: computeCapacity, formatSeconds: formatSeconds };
