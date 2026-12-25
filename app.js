"use strict";

const app = document.querySelector("#app");
const modal = document.querySelector("#dialog");
const rest = document.querySelector("#rest");
const storageKey = "repledger:" + location.pathname.replace(/index\.html$/, "");
const id = () => crypto.randomUUID();
const copy = value => JSON.parse(JSON.stringify(value));
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const kindNames = { weighted: "Weight & reps", bodyweight: "Reps only", assisted: "Assistance & reps", timed: "Duration" };
const tags = ["Working", "Warm-up", "Drop", "Failure"];
const rests = [0, 15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300];
const set = () => ({ kg: null, count: null, tag: tags[0], done: false });
const entry = exercise => ({ id: id(), exercise, notes: "", rest: null, group: "", sets: [set(), set(), set()] });
const routine = (name, exercises = []) => ({ id: id(), name, entries: exercises.map(entry) });
const initial = () => ({
  version: 1, unit: "lb", rest: 90, deadline: null, active: null, history: [], custom: [],
  routines: [
    routine("Upper Body", ["bench", "row", "ohp", "lat"].map(key => exerciseCatalog.find(exercise => exercise.id === key))),
    routine("Lower Body", ["squat", "rdl", "leg-press", "calf"].map(key => exerciseCatalog.find(exercise => exercise.id === key)))
  ]
});
let state = initial();
let tab = "train";
let editing = null;
let viewed = null;
let progressID = "";
let metric = "";
let toast;
let loadFailed = false;

try {
  const saved = localStorage.getItem(storageKey);
  if (saved) state = readBackup(saved);
} catch {
  loadFailed = true;
}

function announce(message) {
  document.querySelector("#notice").textContent = message;
  clearTimeout(toast);
  toast = setTimeout(() => { document.querySelector("#notice").textContent = ""; }, 4500);
}

function save() {
  if (loadFailed) {
    announce("The saved log could not be opened. Restore a backup to resume saving.");
    return;
  }
  try { localStorage.setItem(storageKey, JSON.stringify(state)); }
  catch { announce("Storage is unavailable. Export a backup before closing this app."); }
}

const hasWeight = exercise => ["weighted", "assisted"].includes(exercise.kind);
const fromKg = kg => state.unit === "lb" ? kg / 0.45359237 : kg;
const toKg = weight => state.unit === "lb" ? weight * 0.45359237 : weight;
const round = number => Number(number.toFixed(2));
const format = number => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(number);
const dateText = value => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const valid = (item, exercise) => Number.isInteger(item.count) && item.count > 0 &&
  (!hasWeight(exercise) || (Number.isFinite(item.kg) && item.kg >= 0));
const action = (label, code, extra = "") => `<button type="button" data-action="${code}" ${extra}>${escapeHTML(label)}</button>`;
const head = (title, detail) => `<div class="head"><h1>${escapeHTML(title)}</h1><p>${escapeHTML(detail)}</p></div>`;
const contents = () => editing || state.active;
const names = entries => entries.map(item => item.exercise.name).join(" · ");
const descriptor = (item, exercise) => exercise.kind === "timed" ? `${item.count} sec` :
  hasWeight(exercise) ? `${format(fromKg(item.kg))} ${state.unit} × ${item.count}` : `${item.count} reps`;
const orderedHistory = () => [...state.history].sort((left, right) => right.started - left.started);
const selectOptions = (items, selected) => items.map(([value, label]) =>
  `<option value="${escapeHTML(value)}"${String(value) === String(selected ?? "") ? " selected" : ""}>${escapeHTML(label)}</option>`).join("");

function trainHome() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const weekly = state.history.filter(workout => workout.started >= start.getTime() && workout.started <= Date.now()).length;
  const today = new Date().toLocaleDateString(undefined, {weekday:"long", month:"long", day:"numeric"});
  const count = weekly === 1 ? "1 workout this week" : `${weekly} workouts this week`;
  return `<header class="train-heading"><p class="train-date">${today}</p><h1>Training</h1></header>
    <div class="start-workout">${action("Start empty workout", "start", 'class="primary wide start-button"')}
    <span class="week-count">${count}</span></div>
    <section aria-labelledby="routines-heading" class="routine-list">
    <div class="row between section-heading"><h2 id="routines-heading">Routines</h2>${action("New", "new-routine", 'class="quiet add-button" aria-label="New routine"')}</div>
    ${state.routines.length ? state.routines.map((item, index) => {
      const total = item.entries.reduce((sum, item) => sum + item.sets.length, 0);
      return `<article class="routine-row">
        <div class="routine-body"><h3>${escapeHTML(item.name)}</h3><p>${item.entries.length} exercises <span aria-hidden="true">·</span> ${total} sets</p>
          <p class="routine-exercises">${escapeHTML(names(item.entries))}</p></div>
        <div class="routine-controls">${action("Start", "start", `data-i="${index}" class="routine-start" aria-label="Start ${escapeHTML(item.name)}"`)}
          ${action("Edit", "edit-routine", `data-i="${index}" class="quiet" aria-label="Edit ${escapeHTML(item.name)}"`)}</div></article>`;
    }).join("") : '<p class="empty-routines">Save a routine to reuse its exercises and sets.</p>'}
    </section>`;

}

function begin(template) {
  if (state.active) return announce("Finish or discard your current workout first.");
  const workout = template ? copy(template) : routine("Open workout");
  state.active = { ...workout, id: id(), started: Date.now(), notes: workout.notes || "",
    entries: workout.entries.map(item => ({ ...item, id: id(), sets: item.sets.map(row => ({ ...row, done: false })) })) };
  tab = "train";
  viewed = null;
  save();
  render();
  window.scrollTo(0, 0);
}

function previous(exercise) {
  for (const workout of orderedHistory()) {
    const match = workout.entries.find(item => item.exercise.id === exercise.id);
    if (match) return match.sets;
  }
  return [];
}

function exerciseCard(item, index, template) {
  const prior = template ? [] : previous(item.exercise);
  const weighted = hasWeight(item.exercise);
  const timed = item.exercise.kind === "timed";
  return `<section class="card exercise-card">
    <div class="row between exercise-heading"><div><h3>${escapeHTML(item.exercise.name)}</h3>
    <p>${escapeHTML(item.exercise.muscle)}${item.group ? " · Superset " + escapeHTML(item.group) : ""}</p></div>
    ${action("Options", "exercise-options", `data-i="${index}" class="quiet" aria-label="Options for ${escapeHTML(item.exercise.name)}"`)}</div>
    <div class="grid grid-labels ${weighted ? "" : "slim"}"><small>Set</small><small>Previous</small>
    ${weighted ? `<small>${state.unit}</small>` : ""}<small>${timed ? "Seconds" : "Reps"}</small><small>${template ? "Edit" : "Log"}</small></div>
    ${item.sets.map((row, j) => {
      const last = prior[j];
      const position = `data-i="${index}" data-j="${j}"`;
      const disabled = row.done && !template ? "disabled" : "";
      return `<div class="grid ${weighted ? "" : "slim"} ${row.done && !template ? "checked" : ""}">
        ${action(row.tag === tags[0] ? j + 1 : row.tag[0], "set-options", `${position} aria-label="Set ${j + 1}, ${row.tag}"`)}
        ${last ? action(descriptor(last, item.exercise), "previous", `${position} ${disabled} aria-label="Copy previous set ${j + 1}"`) : "<small>—</small>"}
        ${weighted ? `<input aria-label="Weight for set ${j + 1}" inputmode="decimal" type="number" min="0" max="100000" step="any"
           data-field="weight" ${position} value="${row.kg == null ? "" : round(fromKg(row.kg))}" ${disabled}>` : ""}
        <input aria-label="${timed ? "Seconds" : "Reps"} for set ${j + 1}" inputmode="numeric" type="number" min="1" max="100000"
          data-field="count" ${position} value="${row.count ?? ""}" ${disabled}>
        ${template ? "<small>—</small>" : action(row.done ? "✓" : "○", "toggle-set", `${position} aria-label="${row.done ? "Uncheck" : "Log"} set ${j + 1}"`)}
      </div>`;
    }).join("")}
    ${action("Add set", "add-set", `data-i="${index}" class="quiet add-button add-set"`)}
  </section>`;
}

function workoutScreen(workout, template = false) {
  const completed = workout.entries.reduce((total, item) => total + item.sets.filter(row => row.done).length, 0);
  return `<div class="row between head workout-heading"><h1>${template ? "Edit routine" : "Workout"}</h1>
      ${template ? action("Save routine", "save-routine", 'class="primary"') : action("Finish", "finish", 'class="primary"')}</div>
    <section class="card stack workout-meta"><label class="field">${template ? "Routine name" : "Workout name"}
    <input data-field="name" maxlength="100" value="${escapeHTML(workout.name)}"></label>
    ${template ? "" : `<label class="field">Workout notes<textarea rows="2" data-field="notes" maxlength="4000">${escapeHTML(workout.notes)}</textarea></label><p>${completed} sets logged</p>`}</section>
    ${workout.entries.map((item, index) => exerciseCard(item, index, template)).join("")}
    <div class="actions">${action("Add exercise", "add-exercise", 'class="primary"')}
    ${template ? action("Cancel", "cancel-routine") + (state.routines.some(item => item.id === workout.id) ? action("Delete routine", "delete-routine", 'class="danger"') : "") :
      action("Plate calculator", "plates") + action("Discard", "discard", 'class="danger"')}</div>`;
}

function historyScreen() {
  const workout = state.history.find(item => item.id === viewed);
  if (workout) return `${action("Back to history", "back-history")}${head(workout.name, dateText(workout.started))}
    ${workout.notes ? `<p>${escapeHTML(workout.notes)}</p>` : ""}
    ${workout.entries.map(item => `<section class="card"><h3>${escapeHTML(item.exercise.name)}</h3><p>${escapeHTML(item.notes)}</p>
      ${item.sets.map((row, index) => `<div class="row between list-row"><span>${row.tag === tags[0] ? "Set " + (index + 1) : row.tag}</span><strong>${descriptor(row, item.exercise)}</strong></div>`).join("")}</section>`).join("")}
    <div class="actions">${action("Repeat workout", "repeat", 'class="primary"')}${action("Save as routine", "history-routine")}
    ${action("Edit workout", "history-edit")}${action("Delete workout", "delete-workout", 'class="danger"')}</div>`;
  return `${head("History", `${state.history.length} saved workouts`)}
    ${state.history.length ? orderedHistory().map(item => `<section class="card"><p>${dateText(item.started)}</p><h3>${escapeHTML(item.name)}</h3><p>${escapeHTML(names(item.entries))}</p>
    ${action("View workout", "view-workout", `data-id="${escapeHTML(item.id)}"`)}</section>`).join("") : '<p class="card">Completed workouts will show up here.</p>'}`;
}

const metricNames = {load:"Top weight", volume:"Volume", estimate:"Est. 1RM", reps:"Top reps", time:"Longest set", assistance:"Least assistance"};
const metricsFor = exercise => ({
  weighted: ["load", "volume", "estimate", "reps"], bodyweight: ["reps"], assisted: ["assistance", "reps"], timed: ["time"]
})[exercise.kind];

function metricValue(rows, key) {
  const working = rows.filter(row => row.tag !== "Warm-up");
  if (!working.length) return null;
  if (key === "volume") return working.reduce((total, row) => total + fromKg(row.kg) * row.count, 0);
  if (key === "assistance") return Math.min(...working.map(row => fromKg(row.kg)));
  if (key === "estimate") {
    const values = working.filter(row => row.count <= 10).map(row => fromKg(row.kg) * (row.count === 1 ? 1 : 1 + row.count / 30));
    return values.length ? Math.max(...values) : null;
  }
  return Math.max(...working.map(row => key === "load" ? fromKg(row.kg) : row.count));
}

let chartData = [];
function progressScreen() {
  chartData = [];
  const exercises = [...new Map(state.history.flatMap(workout => workout.entries.map(item => [item.exercise.id, item.exercise]))).values()].sort((a, b) => a.name.localeCompare(b.name));
  if (!exercises.length) return head("Progress", "Exercise trends and personal bests") + '<p class="card">Log a workout to begin tracking progress.</p>';
  const exercise = exercises.find(item => item.id === progressID) || exercises[0];
  progressID = exercise.id;
  const keys = metricsFor(exercise);
  if (!keys.includes(metric)) metric = keys[0];
  chartData = orderedHistory().reverse().flatMap(workout => {
    const value = metricValue(workout.entries.filter(item => item.exercise.id === exercise.id).flatMap(item => item.sets), metric);
    return value == null ? [] : [{ time: workout.started, value }];
  });
  const symbol = metric === "reps" ? "reps" : metric === "time" ? "sec" : state.unit;
  const values = chartData.map(point => point.value);
  const best = metric === "assistance" ? Math.min(...values) : Math.max(...values);
  return `${head("Progress", "Exercise trends and personal bests")}
    <section class="card stack"><label class="field">Exercise<select data-field="progress-exercise">${selectOptions(exercises.map(item => [item.id, item.name]), progressID)}</select></label>
    <label class="field">Metric<select data-field="progress-metric">${selectOptions(keys.map(key => [key, metricNames[key]]), metric)}</select></label></section>
    ${values.length ? `<section class="card"><p>Personal best</p><h2>${format(best)} ${symbol}</h2><canvas id="chart" aria-label="Progress chart. Recent values are listed below."></canvas></section>
    <section class="card"><h2>Recent sessions</h2>${chartData.slice(-8).reverse().map(point => `<div class="row between list-row"><span>${dateText(point.time)}</span><strong>${format(point.value)} ${symbol}</strong></div>`).join("")}</section>` :
    '<p class="card">No working sets match this metric yet.</p>'}`;
}

function drawChart() {
  const canvas = document.querySelector("#chart");
  if (!canvas || !chartData.length) return;
  const width = canvas.clientWidth;
  const scale = devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = 190 * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const values = chartData.map(point => point.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const spread = high - low || Math.max(high * .2, 1);
  const start = chartData[0].time;
  const duration = chartData.at(-1).time - start;
  const points = chartData.map(point => ({
    x: duration ? 38 + (width - 51) * (point.time - start) / duration : width / 2,
    y: 158 - 130 * ((point.value - low) / spread)
  }));
  for (let i = 0; i < 3; i++) {
    const y = 158 - i * 65;
    ctx.strokeStyle = "#dddcd5";
    ctx.beginPath(); ctx.moveTo(37, y); ctx.lineTo(width - 13, y); ctx.stroke();
    ctx.fillStyle = "#6a685f";
    ctx.font = "11px system-ui";
    ctx.fillText(format(low + spread * i / 2), 0, y + 4, 34);
  }
  ctx.strokeStyle = "#a53c24";
  ctx.fillStyle = "#a53c24";
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((point, i) => i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  ctx.stroke();
  for (const point of points) {
    ctx.beginPath(); ctx.arc(point.x, point.y, 4, 0, 2 * Math.PI); ctx.fill();
  }
}

function settingsScreen() {
  return `${head("Settings", "Logging preferences and backups")}
    <section class="card stack"><label class="field">Weight unit<select data-field="unit">${selectOptions([["lb", "Pounds (lb)"], ["kg", "Kilograms (kg)"]], state.unit)}</select></label>
    <label class="field">Default rest<select data-field="rest">${selectOptions(rests.map(value => [value, value ? `${value} sec` : "Off"]), state.rest)}</select></label></section>
    <section class="card actions">${action("Plate calculator", "plates")}</section>
    <section class="card stack"><h2>Your data</h2><p>Workout data is stored on this device. Export a backup to keep a copy or move to another device.</p>
    ${action("Export CSV", "export-csv")}${action("Export backup", "export-backup")}
    <label class="field">Restore web backup<input data-field="import" type="file" accept=".json,application/json"></label></section>`;
}

function render() {
  for (const button of document.querySelectorAll("nav button")) {
    if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  const screens = {
    train: () => editing ? workoutScreen(editing, true) : state.active ? workoutScreen(state.active) : trainHome(),
    history: historyScreen, progress: progressScreen, settings: settingsScreen
  };
  app.innerHTML = screens[tab]();
  if (tab === "progress") drawChart();
  updateRest();
}

function dialog(title, body) {
  modal.innerHTML = `<div class="row between head"><h2 id="dialog-title">${escapeHTML(title)}</h2>${action("Close", "close")}</div>${body}`;
  modal.setAttribute("aria-labelledby", "dialog-title");
  if (!modal.open) modal.showModal();
}

function exercisePicker() {
  dialog("Add exercise", '<label class="field">Search exercises<input type="search" id="search" placeholder="Search name or muscle"></label><div id="matches"></div>' + action("Create custom exercise", "custom"));
  showMatches("");
}

function showMatches(query) {
  const matches = [...exerciseCatalog, ...state.custom].map((exercise, index) => ({ exercise, index }))
    .filter(({ exercise }) => (exercise.name + " " + exercise.muscle).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.exercise.name.localeCompare(b.exercise.name));
  document.querySelector("#matches").innerHTML = matches.map(({exercise, index}) =>
    `<div class="list-row">${action(exercise.name, "pick", `data-i="${index}"`)}</div>`).join("") || '<p>No matching exercises.</p>';
}

function plateResult() {
  const form = document.querySelector("#plate-form");
  if (!form) return;
  const fields = new FormData(form);
  const raw = fields.get("target");
  const bar = Number(fields.get("bar"));
  const target = Number(raw) * Number(fields.get("percent")) / 100;
  const result = document.querySelector("#plate-result");
  if (raw === "" || fields.get("bar") === "") { result.textContent = "Enter your target and bar weight."; return; }
  if (!Number.isFinite(target) || target < bar || bar < 0 || target > 10000) {
    result.textContent = "Enter a target between the bar weight and 10,000.";
    return;
  }
  const sizes = state.unit === "lb" ? [45, 35, 25, 10, 5, 2.5, 1.25] : [25, 20, 15, 10, 5, 2.5, 1.25];
  let left = (target - bar) / 2;
  const rows = [];
  for (const size of sizes) {
    const count = Math.floor((left + 1e-9) / size);
    if (count) rows.push(`<p>${count} × ${size} ${state.unit} per side</p>`);
    left -= count * size;
  }
  result.innerHTML = `${rows.join("") || "<p>Empty bar</p>"}<strong>Loaded total ${format(target - 2 * left)} ${state.unit}</strong>`;
}

function updateRest() {
  rest.hidden = tab !== "train" || !state.active || !state.deadline || !!editing;
  if (rest.hidden) return;
  if (!rest.firstChild) rest.innerHTML = `<div class="row between"><strong id="clock"></strong><div class="actions">${action("+15 sec", "extend")}${action("Dismiss", "stop-rest")}</div></div>`;
  const seconds = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
  document.querySelector("#clock").textContent = seconds ? `Rest ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "Rest complete";
}

function checkSet(item, row, index) {
  if (!row.done && !valid(row, item.exercise)) return announce("Fill in the set before checking it.");
  row.done = !row.done;
  if (!row.done) return;
  const label = item.group.trim().toLowerCase();
  if (label && state.active.entries.some(other => other.id !== item.id &&
    other.group.trim().toLowerCase() === label && other.sets[index] && !other.sets[index].done)) return;
  const seconds = item.rest ?? state.rest;
  state.deadline = seconds ? Date.now() + seconds * 1000 : null;
}

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function csv() {
  const quote = value => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  const rows = orderedHistory().flatMap(workout => workout.entries.flatMap(item => item.sets.map((row, index) => [
    new Date(workout.started).toISOString(), workout.name, item.exercise.name, index + 1, row.tag,
    row.kg === null ? "" : round(fromKg(row.kg)), state.unit, item.exercise.kind === "timed" ? "" : row.count,
    item.exercise.kind === "timed" ? row.count : "", workout.notes, item.notes
  ].map(quote).join(","))));
  return ["date,workout,exercise,set,tag,weight,unit,reps,seconds,workout_notes,exercise_notes", ...rows].join("\r\n") + "\r\n";
}

function readBackup(raw) {
  const data = JSON.parse(raw);
  const text = value => typeof value === "string";
  const count = value => Number.isInteger(value) && value > 0 && value <= 100000;
  const date = value => Number.isFinite(value) && Math.abs(value) < 8.64e15;
  const exercise = item => item && text(item.id) && text(item.name) && text(item.muscle) && Object.hasOwn(kindNames, item.kind);
  const row = set => set && (set.kg === null || (Number.isFinite(set.kg) && set.kg >= 0)) &&
    (set.count === null || count(set.count)) && tags.includes(set.tag) && typeof set.done === "boolean";
  const movement = item => item && text(item.id) && exercise(item.exercise) && text(item.group) && text(item.notes) &&
    (item.rest === null || rests.includes(item.rest)) && Array.isArray(item.sets) && item.sets.length && item.sets.every(row);
  const template = item => item && text(item.id) && text(item.name) && Array.isArray(item.entries) && item.entries.every(movement);
  const session = item => template(item) && text(item.notes) && date(item.started);
  if (!data || data.version !== 1 || !["lb", "kg"].includes(data.unit) || !rests.includes(data.rest) ||
    (data.deadline !== null && !date(data.deadline)) ||
    (data.active !== null && !session(data.active)) ||
    !Array.isArray(data.history) || !data.history.every(session) ||
    !data.history.every(item => item.entries.length && item.entries.every(entry => entry.sets.every(set => set.done && valid(set, entry.exercise)))) ||
    !Array.isArray(data.routines) || !data.routines.every(template) ||
    !Array.isArray(data.custom) || !data.custom.every(exercise)) throw new Error("Invalid RepLedger web backup");
  return data;
}
document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.dataset.tab) {
    tab = button.dataset.tab; render(); window.scrollTo(0, 0); return;
  }
  const i = Number(button.dataset.i), j = Number(button.dataset.j);
  const workout = contents();
  const item = workout?.entries[i];
  const row = item?.sets[j];
  const saved = state.history.find(session => session.id === viewed);
  switch (button.dataset.action) {
    case "start": begin(state.routines[i]); return;
    case "close": modal.close(); return;
    case "new-routine": editing = routine(""); break;
    case "edit-routine": editing = copy(state.routines[i]); break;
    case "cancel-routine": editing = null; break;
    case "delete-routine":
      if (!confirm("Delete this routine?")) return;
      state.routines = state.routines.filter(template => template.id !== editing.id);
      editing = null; break;
    case "save-routine": {
      editing.name = editing.name.trim();
      if (!editing.name || !editing.entries.length) return announce("Name the routine and add at least one exercise.");
      const index = state.routines.findIndex(item => item.id === editing.id);
      if (index < 0) state.routines.push(editing);
      else state.routines[index] = editing;
      editing = null; break;
    }
    case "add-exercise": exercisePicker(); return;
    case "pick":
      workout.entries.push(entry([...exerciseCatalog, ...state.custom][i]));
      modal.close(); break;
    case "custom":
      dialog("Custom exercise", `<form data-form="custom" class="stack">
        <label class="field">Name<input required name="name" maxlength="100"></label>
        <label class="field">Muscle group<input name="muscle" maxlength="60"></label>
        <label class="field">Tracking<select name="kind">${selectOptions(Object.entries(kindNames), "weighted")}</select></label>
        <button type="submit" class="primary">Save and add</button></form>`); return;
    case "exercise-options":
      dialog(item.exercise.name, `<form class="stack" data-form="exercise" data-i="${i}">
        <label class="field">Exercise notes<textarea name="notes" maxlength="4000">${escapeHTML(item.notes)}</textarea></label>
        <label class="field">Rest timer<select name="rest">${selectOptions([["", "Use default"], ...rests.map(value => [value, value ? `${value} sec` : "Off"])], item.rest)}</select></label>
        <label class="field">Superset label<input name="group" maxlength="30" value="${escapeHTML(item.group)}"></label>
        <p>Matching superset labels share a rest break after each round.</p>
        <button type="submit" class="primary">Save options</button>
        ${action("Remove exercise", "remove-exercise", `data-i="${i}" class="danger"`)}</form>`); return;
    case "remove-exercise":
      if (!confirm("Remove this exercise and its sets?")) return;
      workout.entries.splice(i, 1); modal.close(); break;
    case "set-options":
      dialog(`Set ${j + 1}`, `<form class="stack" data-form="set" data-i="${i}" data-j="${j}">
        <label class="field">Set type<select name="tag">${selectOptions(tags.map(tag => [tag, tag]), row.tag)}</select></label>
        <button type="submit" class="primary">Save set type</button>
        ${item.sets.length > 1 ? action("Remove set", "remove-set", `data-i="${i}" data-j="${j}" class="danger"`) : ""}</form>`); return;
    case "remove-set":
      if (row.done && !confirm("Remove this logged set?")) return;
      item.sets.splice(j, 1); modal.close(); break;
    case "add-set": {
      const last = item.sets.at(-1);
      item.sets.push({...set(), kg: last?.kg ?? null, count: last?.count ?? null}); break;
    }
    case "previous": {
      const last = previous(item.exercise)[j];
      row.kg = last.kg; row.count = last.count; break;
    }
    case "toggle-set": checkSet(item, row, j); break;
    case "extend": state.deadline = Math.max(state.deadline || 0, Date.now()) + 15000; save(); updateRest(); return;
    case "stop-rest": state.deadline = null; save(); updateRest(); return;
    case "finish": {
      const entries = workout.entries.map(item => ({...item, sets: item.sets.filter(row => row.done && valid(row, item.exercise))}))
        .filter(item => item.sets.length);
      if (!entries.length) return announce("Log at least one set before finishing.");
      if (workout.entries.some(item => item.sets.some(row => !row.done)) && !confirm("Finish and save only the checked sets?")) return;
      state.history.push({...workout, name: workout.name.trim() || "Open workout", entries, finished: Date.now()});
      state.active = null; state.deadline = null; viewed = workout.id; tab = "history";
      window.scrollTo(0, 0); break;
    }
    case "discard":
      if (!confirm("Discard this workout?")) return;
      state.active = null; state.deadline = null; break;
    case "view-workout": viewed = button.dataset.id; window.scrollTo(0, 0); break;
    case "back-history": viewed = null; break;
    case "repeat": begin(saved); return;
    case "history-routine":
      editing = {id: id(), name: saved.name, entries: copy(saved.entries)};
      for (const movement of editing.entries) for (const row of movement.sets) row.done = false;
      tab = "train"; window.scrollTo(0, 0); break;
    case "history-edit":
      dialog("Edit workout details", `<form class="stack" data-form="history">
        <label class="field">Workout name<input name="name" maxlength="100" required value="${escapeHTML(saved.name)}"></label>
        <label class="field">Notes<textarea name="notes" maxlength="4000">${escapeHTML(saved.notes)}</textarea></label>
        <button type="submit" class="primary">Save details</button></form>`); return;
    case "delete-workout":
      if (!confirm("Delete this workout from history?")) return;
      state.history = state.history.filter(workout => workout.id !== viewed);
      viewed = null; break;
    case "plates":
      dialog("Plate calculator", `<form id="plate-form" class="stack">
        <label class="field">Target weight (${state.unit})<input name="target" type="number" inputmode="decimal" min="0" step="any"></label>
        <label class="field">Empty bar (${state.unit})<input name="bar" type="number" inputmode="decimal" min="0" step="any" value="${state.unit === "lb" ? 45 : 20}"></label>
        <label class="field">Percentage of target<select name="percent">${selectOptions([25, 40, 50, 60, 70, 75, 80, 90, 100].map(value => [value, value + "%"]), 100)}</select></label>
        <div id="plate-result" aria-live="polite"></div></form>`); plateResult(); return;
    case "export-csv": download("RepLedger-Workouts.csv", csv(), "text/csv"); return;
    case "export-backup": download("RepLedger-Web-Backup.json", JSON.stringify(state, null, 2), "application/json"); return;
    default: return;
  }
  save(); render();
});

document.addEventListener("submit", event => {
  const form = event.target;
  if (!modal.contains(form)) return;
  event.preventDefault();
  const data = new FormData(form);
  const item = contents()?.entries[Number(form.dataset.i)];
  switch (form.dataset.form) {
    case "custom": {
      const name = data.get("name").trim();
      if (!name) return announce("Enter an exercise name.");
      const exercise = { id: id(), name, muscle: data.get("muscle").trim() || "Other", kind: data.get("kind") };
      state.custom.push(exercise);
      contents().entries.push(entry(exercise)); break;
    }
    case "exercise":
      item.notes = data.get("notes");
      item.group = data.get("group").trim();
      item.rest = data.get("rest") === "" ? null : Number(data.get("rest")); break;
    case "set": item.sets[Number(form.dataset.j)].tag = data.get("tag"); break;
    case "history": {
      const workout = state.history.find(session => session.id === viewed);
      workout.name = data.get("name").trim() || "Open workout";
      workout.notes = data.get("notes"); break;
    }
    default: return;
  }
  modal.close(); save(); render();
});

document.addEventListener("input", event => {
  const field = event.target;
  if (field.id === "search") { showMatches(field.value); return; }
  if (field.closest("#plate-form")) { plateResult(); return; }
  const target = field.dataset.field;
  if (!["name", "notes", "weight", "count"].includes(target)) return;
  const workout = contents();
  if (!workout) return;
  if (target === "name" || target === "notes") {
    workout[target] = field.value;
  } else {
    const row = workout.entries[Number(field.dataset.i)].sets[Number(field.dataset.j)];
    const value = field.valueAsNumber;
    const allowed = Number.isFinite(value) && value <= 100000;
    if (target === "weight") row.kg = allowed && value >= 0 ? toKg(value) : null;
    else row.count = allowed && Number.isInteger(value) && value >= 1 ? value : null;
  }
  if (!editing) save();
});

document.addEventListener("change", async event => {
  const field = event.target;
  switch (field.dataset.field) {
    case "unit": state.unit = field.value; break;
    case "rest": state.rest = Number(field.value); break;
    case "progress-exercise": progressID = field.value; metric = ""; break;
    case "progress-metric": metric = field.value; break;
    case "import": {
      const file = field.files[0];
      field.value = "";
      if (!file) return;
      try {
        const restored = readBackup(await file.text());
        if (!confirm("Replace the current web log with this backup?")) return;
        state = restored; state.deadline = null; editing = null; viewed = null; loadFailed = false;
      } catch {
        announce("Choose a JSON backup exported from RepLedger for Safari."); return;
      }
      break;
    }
    default: return;
  }
  save(); render();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", {updateViaCache:"none"}).then(() => navigator.serviceWorker.ready).then(() => {
    document.querySelector("#offline").textContent = "Offline ready";
  }).catch(() => {});
}
setInterval(updateRest, 500);
window.addEventListener("resize", drawChart);
render();
if (loadFailed) announce("Your saved log could not be opened. Restore a web backup in Settings.");
