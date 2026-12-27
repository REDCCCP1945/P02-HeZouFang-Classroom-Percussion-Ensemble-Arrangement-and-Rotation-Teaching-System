"use strict";

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_PATH = path.join(DATA_DIR, "db.json");

function makeStudents(count) {
  const list = [];
  for (let i = 1; i <= count; i++) {
    const no = i < 10 ? "0" + i : String(i);
    list.push({
      id: "stu_" + no,
      name: "学生" + no,
      fixedSeat: i === 5 || i === 17,
      note: ""
    });
  }
  return list;
}

function defaultData() {
  return {
    version: 1,
    instruments: [
      { id: "ins_handdrum", name: "手鼓", category: "skin", sets: 4, mallets: "鼓槌4副", position: "器材柜A", movable: true, enabled: true },
      { id: "ins_claves", name: "响板", category: "wood", sets: 3, mallets: "", position: "器材柜A", movable: true, enabled: true },
      { id: "ins_shaker", name: "沙锤", category: "shaker", sets: 3, mallets: "", position: "器材柜B", movable: true, enabled: true },
      { id: "ins_triangle", name: "三角铁", category: "metal", sets: 1, mallets: "敲棒1支", position: "器材柜B", movable: true, enabled: true },
      { id: "ins_cymbal", name: "钹", category: "metal", sets: 1, mallets: "", position: "器材柜C", movable: false, enabled: true }
    ],
    classes: [
      { id: "cls_401", name: "四年级(1)班", students: makeStudents(40) }
    ],
    pieces: [
      {
        id: "pc_steady",
        title: "稳定拍与休止进入练习",
        meter: "4/4",
        bpm: 80,
        goals: ["稳定拍", "休止后进入", "声部交替"],
        lockedParts: ["p_handdrum"],
        parts: [
          {
            id: "p_handdrum", name: "手鼓声部", instrument: "手鼓",
            events: [
              { beat: 0, duration: 1, rest: false, accent: true },
              { beat: 1, duration: 1, rest: false, accent: false },
              { beat: 2, duration: 1, rest: false, accent: false },
              { beat: 3, duration: 1, rest: false, accent: false }
            ]
          },
          {
            id: "p_claves", name: "响板声部", instrument: "响板",
            events: [
              { beat: 0, duration: 1, rest: true, accent: false },
              { beat: 1, duration: 1, rest: false, accent: true },
              { beat: 2, duration: 1, rest: true, accent: false },
              { beat: 3, duration: 1, rest: false, accent: false }
            ]
          },
          {
            id: "p_shaker", name: "沙锤声部", instrument: "沙锤",
            events: [
              { beat: 0, duration: 0.5, rest: false, accent: false },
              { beat: 0.5, duration: 0.5, rest: false, accent: false },
              { beat: 1, duration: 0.5, rest: false, accent: false },
              { beat: 1.5, duration: 0.5, rest: false, accent: false },
              { beat: 2, duration: 0.5, rest: false, accent: false },
              { beat: 2.5, duration: 0.5, rest: false, accent: false },
              { beat: 3, duration: 0.5, rest: false, accent: false },
              { beat: 3.5, duration: 0.5, rest: false, accent: false }
            ]
          },
          {
            id: "p_body", name: "声势声部", instrument: "拍手",
            events: [
              { beat: 0, duration: 1, rest: false, accent: true },
              { beat: 1, duration: 1, rest: true, accent: false },
              { beat: 2, duration: 1, rest: false, accent: false },
              { beat: 3, duration: 1, rest: true, accent: false }
            ]
          }
        ]
      },
      {
        id: "pc_triangle",
        title: "三角铁延音听辨",
        meter: "4/4",
        bpm: 72,
        goals: ["音色辨别", "金属延音"],
        lockedParts: ["p_triangle"],
        parts: [
          {
            id: "p_triangle", name: "三角铁声部", instrument: "三角铁",
            events: [
              { beat: 0, duration: 1, rest: false, accent: true },
              { beat: 1, duration: 1, rest: true, accent: false },
              { beat: 2, duration: 1, rest: true, accent: false },
              { beat: 3, duration: 1, rest: true, accent: false }
            ]
          }
        ]
      }
    ],
    plans: [],
    observations: []
  };
}

function ensure() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    save(defaultData());
  }
}

function load() {
  ensure();
  return JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
}

function save(data) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, DB_PATH);
}

function nextId(prefix, list) {
  let max = 0;
  for (const item of list || []) {
    const m = new RegExp("^" + prefix + "_(\\d+)$").exec(item.id || "");
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return prefix + "_" + String(max + 1).padStart(2, "0");
}

module.exports = { DATA_DIR: DATA_DIR, DB_PATH: DB_PATH, defaultData: defaultData, load: load, save: save, nextId: nextId };
