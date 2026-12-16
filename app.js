'use strict';

/* =====================================================================
   Guimosthenics — workout planner & progress tracker (offline PWA)
   All data lives in localStorage under STORAGE_KEY as one JSON document,
   which is exactly what Export writes and Import reads.
   ===================================================================== */

const STORAGE_KEY = 'guimosthenics:data';
const DATA_VERSION = 1;

const DEFAULT_MUSCLES = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Forearms',
  'Core', 'Glutes', 'Quads', 'Hamstrings', 'Calves',
];

const DEFAULT_EXERCISES = [
  ['Push-up', 'Hands shoulder-width, body in a straight line, chest to the floor.', ['Chest', 'Triceps', 'Shoulders', 'Core']],
  ['Pull-up', 'Overhand grip, from dead hang until the chin clears the bar.', ['Back', 'Biceps', 'Forearms']],
  ['Chin-up', 'Underhand grip, shoulder-width, chin over the bar.', ['Back', 'Biceps']],
  ['Dip', 'On parallel bars, lower until shoulders are below elbows, press up.', ['Chest', 'Triceps', 'Shoulders']],
  ['Inverted row', 'Under a low bar or rings, pull the chest to the bar with a rigid body.', ['Back', 'Biceps']],
  ['Pike push-up', 'Hips high, lower the head towards the floor between the hands.', ['Shoulders', 'Triceps']],
  ['Squat', 'Feet shoulder-width, hips below knees, chest up.', ['Quads', 'Glutes']],
  ['Bulgarian split squat', 'Rear foot elevated, drop the back knee towards the floor.', ['Quads', 'Glutes', 'Hamstrings']],
  ['Pistol squat', 'Single-leg squat with the other leg extended in front.', ['Quads', 'Glutes', 'Core']],
  ['Nordic curl', 'Kneeling with ankles anchored, lower the torso forward slowly.', ['Hamstrings']],
  ['Glute bridge', 'On your back, drive hips up by squeezing the glutes.', ['Glutes', 'Hamstrings']],
  ['Calf raise', 'On a step edge, full stretch at the bottom, pause at the top.', ['Calves']],
  ['Hanging leg raise', 'From a dead hang, raise straight legs to hip height or higher.', ['Core', 'Forearms']],
  ['Plank', 'Forearms and toes, body in a straight line. Log the hold time in seconds.', ['Core', 'Shoulders']],
  ['Hollow body hold', 'Lower back pressed to the floor, arms and legs extended. Log seconds.', ['Core']],
  ['Dead hang', 'Hang from the bar with active shoulders. Log seconds.', ['Forearms', 'Back']],
];

/* ---------- small helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => toISO(new Date());
const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dayNumber = (s) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); };
const fmtDate = (s, opts) => parseISO(s).toLocaleDateString(undefined, opts);
const fmtShort = (s) => fmtDate(s, { day: 'numeric', month: 'short', year: s.slice(0, 4) === todayISO().slice(0, 4) ? undefined : '2-digit' });
const fmtLong = (s) => fmtDate(s, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ago = (days) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : days < 0 ? `in ${-days}d` : `${days}d ago`);

/* ---------- storage ---------- */
function seedData() {
  return {
    app: 'guimosthenics',
    version: DATA_VERSION,
    muscles: [...DEFAULT_MUSCLES],
    exercises: DEFAULT_EXERCISES.map(([name, description, muscles]) => ({ id: uid(), name, description, muscles })),
    workouts: [],
    meta: { createdAt: new Date().toISOString() },
  };
}

function normalize(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.exercises) || !Array.isArray(d.workouts)) {
    throw new Error('Not a Guimosthenics backup (missing exercises/workouts).');
  }
  return {
    app: 'guimosthenics',
    version: DATA_VERSION,
    muscles: Array.isArray(d.muscles) ? d.muscles.map(String) : [...DEFAULT_MUSCLES],
    exercises: d.exercises.map((e) => ({
      id: String(e.id || uid()),
      name: String(e.name || 'Unnamed'),
      description: String(e.description || ''),
      muscles: Array.isArray(e.muscles) ? e.muscles.map(String) : [],
      ...(e.archived ? { archived: true } : {}),
    })),
    workouts: d.workouts
      .filter((w) => /^\d{4}-\d{2}-\d{2}$/.test(w.date))
      .map((w) => ({
        id: String(w.id || uid()),
        date: w.date,
        notes: String(w.notes || ''),
        entries: (w.entries || []).map((en) => ({
          id: String(en.id || uid()),
          exerciseId: String(en.exerciseId),
          notes: String(en.notes || ''),
          sets: (en.sets || []).map((s) => ({ reps: num(s.reps), kg: num(s.kg), sec: num(s.sec) })),
        })),
      })),
    meta: d.meta && typeof d.meta === 'object' ? d.meta : {},
  };
}

function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (err) {
    console.error('Could not read saved data', err);
    alert('Saved data could not be read. Starting with defaults; restore from a backup in the Data tab.');
  }
  return seedData();
}

let db = load();
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch (err) {
    alert('Saving failed: ' + err.message);
  }
}

/* ---------- data helpers ---------- */
const exById = (id) => db.exercises.find((e) => e.id === id);
const exName = (id) => exById(id)?.name ?? 'Deleted exercise';
const workoutFor = (date) => db.workouts.find((w) => w.date === date);
const sortedWorkouts = () => [...db.workouts].sort((a, b) => (a.date < b.date ? 1 : -1));

function ensureWorkout(date) {
  let w = workoutFor(date);
  if (!w) {
    w = { id: uid(), date, notes: '', entries: [] };
    db.workouts.push(w);
  }
  return w;
}

function dropIfEmpty(date) {
  const w = workoutFor(date);
  if (w && !w.entries.length && !w.notes.trim()) db.workouts = db.workouts.filter((x) => x !== w);
}

function coveredMuscles(w) {
  const set = new Set();
  w?.entries.forEach((en) => exById(en.exerciseId)?.muscles.forEach((m) => set.add(m)));
  return set;
}

/** Stats for every exercise, relative to `refDate`, ignoring the workout on `excludeDate`. */
function allStats(refDate, excludeDate) {
  const stats = new Map();
  for (const w of db.workouts) {
    if (w.date === excludeDate) continue;
    const diff = daysBetween(w.date, refDate);
    if (diff < 0) continue;
    const seen = new Set();
    for (const en of w.entries) {
      if (seen.has(en.exerciseId)) continue;
      seen.add(en.exerciseId);
      let s = stats.get(en.exerciseId);
      if (!s) stats.set(en.exerciseId, (s = { last: null, c30: 0, c90: 0, c365: 0 }));
      if (!s.last || w.date > s.last) s.last = w.date;
      if (diff < 30) s.c30++;
      if (diff < 90) s.c90++;
      if (diff < 365) s.c365++;
    }
  }
  return stats;
}

function previousEntry(exerciseId, beforeDate) {
  const w = sortedWorkouts().find((x) => x.date < beforeDate && x.entries.some((e) => e.exerciseId === exerciseId));
  return w ? { date: w.date, entry: w.entries.find((e) => e.exerciseId === exerciseId) } : null;
}

function setLabel(s) {
  const parts = [];
  if (s.reps != null) parts.push(String(s.reps));
  if (s.sec != null) parts.push(`${s.sec}s`);
  let label = parts.join(' / ') || '—';
  if (s.kg != null && s.kg !== 0) label += ` @${s.kg > 0 ? '+' : ''}${s.kg}kg`;
  return label;
}

/** "3×10, 8" style summary, grouping consecutive identical sets. */
function setsSummary(sets) {
  const real = sets.filter((s) => s.reps != null || s.sec != null || s.kg != null);
  if (!real.length) return '';
  const groups = [];
  for (const s of real) {
    const l = setLabel(s);
    const g = groups[groups.length - 1];
    if (g && g.l === l) g.n++;
    else groups.push({ l, n: 1 });
  }
  return groups.map((g) => (g.n > 1 ? `${g.n}×${g.l}` : g.l)).join(', ');
}

/* ---------- UI state ---------- */
const VIEWS = ['workout', 'calendar', 'exercises', 'data'];
const ui = {
  view: VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'workout',
  date: todayISO(),
  filterMuscle: null,
  search: '',
  sort: 'gaps',
  calMonth: todayISO().slice(0, 7),
  calDay: todayISO(),
  exSearch: '',
  sheet: null,
};

const view = $('#view');

function render() {
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === ui.view));
  ({ workout: renderWorkout, calendar: renderCalendar, exercises: renderExercises, data: renderData })[ui.view]();
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 1600);
}

/* =====================================================================
   Workout builder
   ===================================================================== */
function renderWorkout() {
  view.innerHTML = `
    <div class="wk">
      <div class="wk-top">
        <div class="date-row">
          <button class="icon-btn" data-action="date-shift" data-n="-1" aria-label="Previous day">‹</button>
          <label class="date-label"><span>${esc(fmtLong(ui.date))}</span>
            <input type="date" id="wk-date" value="${ui.date}" aria-label="Workout date"></label>
          <button class="icon-btn" data-action="date-shift" data-n="1" aria-label="Next day">›</button>
        </div>
        <div class="coverage-head">
          <span id="cov-count" class="muted"></span>
          <span class="row">
            ${ui.date !== todayISO() ? '<button class="pill" data-action="date-today">Today</button>' : ''}
            <button class="pill" data-action="wk-notes" id="notes-btn">Notes</button>
          </span>
        </div>
        <div id="coverage" class="coverage"></div>
      </div>
      <div class="cols">
        <section class="col">
          <div class="col-h"><span>Selected</span><span id="sel-count"></span></div>
          <div id="sel-list" class="col-body"></div>
        </section>
        <section class="col">
          <div class="col-h"><span>All exercises</span></div>
          <div class="col-tools">
            <input type="search" id="ex-search" class="field" placeholder="Search…" value="${esc(ui.search)}">
            <select id="ex-sort" class="field">
              <option value="gaps">Fills muscle gaps</option>
              <option value="recent">Least recently done</option>
              <option value="name">Name</option>
              <option value="frequent">Most done (90d)</option>
            </select>
          </div>
          <div id="all-list" class="col-body"></div>
        </section>
      </div>
    </div>`;
  $('#ex-sort').value = ui.sort;
  renderWorkoutParts();
}

function renderWorkoutParts() {
  const w = workoutFor(ui.date);
  const covered = coveredMuscles(w);
  const stats = allStats(ui.date, ui.date);

  // Muscle coverage
  $('#cov-count').innerHTML = `Muscles covered: <b style="color:var(--text)">${db.muscles.filter((m) => covered.has(m)).length}/${db.muscles.length}</b>${ui.filterMuscle ? ` · filtering ${esc(ui.filterMuscle)}` : ''}`;
  $('#coverage').innerHTML = db.muscles
    .map((m) => `<button class="mchip ${covered.has(m) ? 'covered' : ''} ${ui.filterMuscle === m ? 'filter' : ''}" data-action="filter-muscle" data-m="${esc(m)}">${covered.has(m) ? '✓ ' : ''}${esc(m)}</button>`)
    .join('');
  $('#notes-btn').textContent = w?.notes.trim() ? 'Notes ✎' : 'Notes';

  // Selected column
  const entries = w?.entries ?? [];
  $('#sel-count').textContent = entries.length || '';
  $('#sel-list').innerHTML = entries.length
    ? entries
        .map((en) => {
          const ex = exById(en.exerciseId);
          const sum = setsSummary(en.sets);
          return `<button class="card sel-entry" data-action="open-entry" data-id="${en.id}">
            <div class="name"><span>${esc(ex?.name ?? 'Deleted exercise')}</span></div>
            <div class="chips">${(ex?.muscles ?? []).map((m) => `<span class="chip">${esc(m)}</span>`).join('')}</div>
            <div class="summary ${sum ? '' : 'none'}">${sum ? esc(sum) : 'Tap to log sets'}</div>
          </button>`;
        })
        .join('')
    : `<div class="empty">Tap exercises on the right to build this workout.<br><br>Muscles with a dashed outline aren't covered yet.</div>`;

  // All exercises column
  const selectedIds = new Set(entries.map((e) => e.exerciseId));
  const q = ui.search.trim().toLowerCase();
  const uncovered = db.muscles.filter((m) => !covered.has(m));
  let list = db.exercises.filter((e) => !e.archived);
  if (ui.filterMuscle) list = list.filter((e) => e.muscles.includes(ui.filterMuscle));
  if (q) list = list.filter((e) => (e.name + ' ' + e.description + ' ' + e.muscles.join(' ')).toLowerCase().includes(q));

  const lastKey = (e) => stats.get(e.id)?.last ?? '0000-00-00';
  const gapScore = (e) => e.muscles.filter((m) => uncovered.includes(m)).length;
  const sorters = {
    name: (a, b) => a.name.localeCompare(b.name),
    recent: (a, b) => lastKey(a).localeCompare(lastKey(b)) || a.name.localeCompare(b.name),
    frequent: (a, b) => (stats.get(b.id)?.c90 ?? 0) - (stats.get(a.id)?.c90 ?? 0) || a.name.localeCompare(b.name),
    gaps: (a, b) => gapScore(b) - gapScore(a) || lastKey(a).localeCompare(lastKey(b)) || a.name.localeCompare(b.name),
  };
  list.sort(sorters[ui.sort]);
  // Already-selected exercises go to the bottom so the useful choices stay on top.
  list.sort((a, b) => selectedIds.has(a.id) - selectedIds.has(b.id));

  $('#all-list').innerHTML = list.length
    ? list
        .map((e) => {
          const s = stats.get(e.id);
          const isSel = selectedIds.has(e.id);
          const last = s?.last
            ? `Last: <b>${esc(fmtShort(s.last))}</b> · ${ago(daysBetween(s.last, ui.date))}`
            : `<span class="never">Never done</span>`;
          return `<button class="card ${isSel ? 'is-sel' : ''}" data-action="toggle-ex" data-id="${e.id}">
            <div class="name"><span>${esc(e.name)}</span>${isSel ? '<span class="check">✓</span>' : ''}</div>
            ${e.description ? `<div class="desc">${esc(e.description)}</div>` : ''}
            <div class="chips">${e.muscles.map((m) => `<span class="chip ${uncovered.includes(m) ? 'hot' : ''}">${esc(m)}</span>`).join('')}</div>
            <div class="meta">${last}</div>
            <div class="counts">
              <span><b>${s?.c30 ?? 0}</b>30d</span><span><b>${s?.c90 ?? 0}</b>90d</span><span><b>${s?.c365 ?? 0}</b>1y</span>
            </div>
          </button>`;
        })
        .join('')
    : `<div class="empty">No exercises match.</div>`;
}

function toggleExercise(exId) {
  const w = workoutFor(ui.date);
  const existing = w?.entries.find((e) => e.exerciseId === exId);
  if (existing) {
    if (setsSummary(existing.sets) && !confirm(`Remove ${exName(exId)} and its logged sets from this workout?`)) return;
    w.entries = w.entries.filter((e) => e !== existing);
    dropIfEmpty(ui.date);
    toast(`Removed ${exName(exId)}`);
  } else {
    ensureWorkout(ui.date).entries.push({ id: uid(), exerciseId: exId, notes: '', sets: [] });
    toast(`Added ${exName(exId)}`);
  }
  save();
  const scroll = [$('#sel-list').scrollTop, $('#all-list').scrollTop];
  renderWorkoutParts();
  [$('#sel-list').scrollTop, $('#all-list').scrollTop] = scroll;
}

/* =====================================================================
   Bottom sheets
   ===================================================================== */
function openSheet(state) {
  ui.sheet = state;
  renderSheet();
  $('#sheet').hidden = false;
  $('#sheet-backdrop').hidden = false;
  $('#sheet').scrollTop = 0;
}

function closeSheet() {
  if (ui.sheet?.type === 'entry' || ui.sheet?.type === 'notes') {
    dropIfEmpty(ui.sheet.date);
    save();
  }
  ui.sheet = null;
  $('#sheet').hidden = true;
  $('#sheet-backdrop').hidden = true;
  render();
}

function renderSheet() {
  const s = ui.sheet;
  const el = $('#sheet');
  if (s.type === 'entry') el.innerHTML = entrySheetHTML(s);
  else if (s.type === 'exercise') el.innerHTML = exerciseSheetHTML(s);
  else if (s.type === 'notes') el.innerHTML = notesSheetHTML(s);
}

function currentEntry() {
  const s = ui.sheet;
  return workoutFor(s.date)?.entries.find((e) => e.id === s.entryId);
}

function entrySheetHTML(s) {
  const w = workoutFor(s.date);
  const en = currentEntry();
  if (!en) return '';
  const ex = exById(en.exerciseId);
  const idx = w.entries.indexOf(en);
  const prev = previousEntry(en.exerciseId, s.date);
  const rows = en.sets
    .map(
      (set, i) => `<tr>
      <td>${i + 1}</td>
      <td><input inputmode="numeric" data-set="${i}" data-field="reps" value="${set.reps ?? ''}" placeholder="–"></td>
      <td><input inputmode="decimal" data-set="${i}" data-field="kg" value="${set.kg ?? ''}" placeholder="–"></td>
      <td><input inputmode="numeric" data-set="${i}" data-field="sec" value="${set.sec ?? ''}" placeholder="–"></td>
      <td><button class="del" data-action="del-set" data-i="${i}" aria-label="Delete set">×</button></td>
    </tr>`
    )
    .join('');
  return `<div class="grab"></div>
    <h2>${esc(ex?.name ?? 'Deleted exercise')}</h2>
    ${ex?.description ? `<p class="muted" style="margin:0 0 8px">${esc(ex.description)}</p>` : ''}
    <div class="chips">${(ex?.muscles ?? []).map((m) => `<span class="chip">${esc(m)}</span>`).join('')}</div>
    <div class="prev">${
      prev
        ? `Last time (${esc(fmtShort(prev.date))}, ${ago(daysBetween(prev.date, s.date))}): <b>${esc(setsSummary(prev.entry.sets) || 'no sets logged')}</b>${prev.entry.notes ? `<br><span class="muted">${esc(prev.entry.notes)}</span>` : ''}`
        : '<span class="muted">First time doing this exercise.</span>'
    }</div>
    <table class="sets">
      <thead><tr><th>#</th><th>Reps</th><th>+kg</th><th>Sec</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="muted" style="text-align:left;padding:8px 4px">No sets yet.</td></tr>'}</tbody>
    </table>
    <div class="row">
      <button class="btn grow" data-action="add-set">+ Add set${en.sets.length ? ' (copy last)' : ''}</button>
      ${prev && setsSummary(prev.entry.sets) && !en.sets.length ? '<button class="btn" data-action="copy-prev">Copy last time</button>' : ''}
    </div>
    <label class="lbl" for="entry-notes">Notes</label>
    <textarea id="entry-notes" class="field" placeholder="Grip, tempo, how it felt…">${esc(en.notes)}</textarea>
    <div class="sheet-actions">
      <button class="btn" data-action="entry-move" data-n="-1" ${idx === 0 ? 'disabled' : ''}>↑ Up</button>
      <button class="btn" data-action="entry-move" data-n="1" ${idx === w.entries.length - 1 ? 'disabled' : ''}>↓ Down</button>
      <button class="btn danger" data-action="entry-remove">Remove</button>
    </div>
    <div class="sheet-actions"><button class="btn primary" data-action="sheet-close">Done</button></div>`;
}

function notesSheetHTML(s) {
  const w = workoutFor(s.date);
  return `<div class="grab"></div>
    <h2>Workout notes</h2>
    <p class="muted" style="margin:0 0 8px">${esc(fmtLong(s.date))}</p>
    <textarea id="workout-notes" class="field" style="min-height:140px" placeholder="Energy, sleep, bodyweight, location…">${esc(w?.notes ?? '')}</textarea>
    ${w ? '<div class="sheet-actions"><button class="btn danger" data-action="workout-delete">Delete whole workout</button></div>' : ''}
    <div class="sheet-actions"><button class="btn primary" data-action="sheet-close">Done</button></div>`;
}

function exerciseSheetHTML(s) {
  const d = s.draft;
  const usedIn = db.workouts.filter((w) => w.entries.some((e) => e.exerciseId === d.id)).length;
  const muscles = [...new Set([...db.muscles, ...d.muscles])];
  return `<div class="grab"></div>
    <h2>${s.isNew ? 'New exercise' : 'Edit exercise'}</h2>
    <label class="lbl" for="exf-name">Name</label>
    <input id="exf-name" class="field" value="${esc(d.name)}" placeholder="e.g. Archer push-up">
    <label class="lbl" for="exf-desc">Description</label>
    <textarea id="exf-desc" class="field" placeholder="Technique cues, progression, equipment…">${esc(d.description)}</textarea>
    <label class="lbl">Muscles targeted</label>
    <div class="chips" id="exf-muscles">${muscles
      .map((m) => `<button class="chip big ${d.muscles.includes(m) ? 'sel' : ''}" data-action="exf-muscle" data-m="${esc(m)}">${esc(m)}</button>`)
      .join('')}</div>
    ${!s.isNew ? `<p class="muted small" style="margin-top:14px">Used in ${plural(usedIn, 'workout')}.</p>` : ''}
    <div class="sheet-actions">
      ${!s.isNew ? `<button class="btn danger" data-action="exf-delete">${usedIn ? (d.archived ? 'Restore' : 'Archive') : 'Delete'}</button>` : ''}
      <button class="btn" data-action="sheet-cancel">Cancel</button>
      <button class="btn primary" data-action="exf-save">Save</button>
    </div>`;
}

/* =====================================================================
   Calendar
   ===================================================================== */
function renderCalendar() {
  const [y, m] = ui.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday-first
  const gridStart = toISO(new Date(y, m - 1, 1 - startOffset));
  const byDate = new Map(db.workouts.map((w) => [w.date, w]));
  const today = todayISO();

  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    if (i >= 35 && d.slice(0, 7) !== ui.calMonth) break;
    const w = byDate.get(d);
    const cls = ['cal-day', d.slice(0, 7) !== ui.calMonth && 'out', w?.entries.length && 'has', d === today && 'today', d === ui.calDay && 'picked']
      .filter(Boolean)
      .join(' ');
    cells += `<button class="${cls}" data-action="cal-pick" data-d="${d}">${Number(d.slice(8))}${w?.entries.length ? `<span class="dot">${w.entries.length} ex</span>` : ''}</button>`;
  }

  const monthWorkouts = db.workouts.filter((w) => w.date.startsWith(ui.calMonth) && w.entries.length);
  const monthSets = monthWorkouts.reduce((n, w) => n + w.entries.reduce((k, e) => k + e.sets.length, 0), 0);
  const last30 = db.workouts.filter((w) => w.entries.length && daysBetween(w.date, today) >= 0 && daysBetween(w.date, today) < 30).length;

  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const dows = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="cal-dow">${d}</div>`).join('');

  view.innerHTML = `<div class="page">
    <div class="cal-head">
      <button class="icon-btn" data-action="cal-shift" data-n="-1" aria-label="Previous month">‹</button>
      <h1>${esc(title)}</h1>
      <button class="icon-btn" data-action="cal-shift" data-n="1" aria-label="Next month">›</button>
    </div>
    <div class="cal-grid">${dows}${cells}</div>
    <div class="cal-summary">
      <div class="stat"><b>${monthWorkouts.length}</b><span>workouts this month</span></div>
      <div class="stat"><b>${monthSets}</b><span>sets this month</span></div>
      <div class="stat"><b>${last30}</b><span>workouts, last 30d</span></div>
    </div>
    ${dayDetailHTML(ui.calDay)}
  </div>`;
}

function dayDetailHTML(date) {
  const w = workoutFor(date);
  const head = `<h3>${esc(fmtLong(date))}</h3>`;
  if (!w || (!w.entries.length && !w.notes)) {
    return `${head}<p class="muted">No workout logged.</p>
      <button class="btn primary block" data-action="cal-open" data-d="${date}">Plan a workout for this day</button>`;
  }
  const covered = coveredMuscles(w);
  return `${head}
    <div class="chips" style="margin-bottom:10px">${db.muscles.map((m) => `<span class="chip ${covered.has(m) ? 'sel' : ''}">${esc(m)}</span>`).join('')}</div>
    ${w.notes ? `<div class="day-entry"><div class="notes" style="margin:0">${esc(w.notes)}</div></div>` : ''}
    ${w.entries
      .map(
        (en) => `<div class="day-entry">
          <div class="name">${esc(exName(en.exerciseId))}</div>
          <div class="sets-line ${setsSummary(en.sets) ? '' : 'muted'}">${esc(setsSummary(en.sets) || 'No sets logged')}</div>
          ${en.sets.length > 1 ? `<ol class="set-list">${en.sets.map((s) => `<li>${esc(setLabel(s))}</li>`).join('')}</ol>` : ''}
          ${en.notes ? `<div class="notes">${esc(en.notes)}</div>` : ''}
        </div>`
      )
      .join('')}
    <button class="btn block" data-action="cal-open" data-d="${date}">Edit this workout</button>`;
}

/* =====================================================================
   Exercises library
   ===================================================================== */
function renderExercises() {
  view.innerHTML = `<div class="page">
    <div class="row" style="justify-content:space-between"><h1>Exercises</h1>
      <button class="btn primary" data-action="ex-new">+ New</button></div>
    <input type="search" id="lib-search" class="field" placeholder="Search name, description, muscle…" value="${esc(ui.exSearch)}" style="margin-bottom:12px">
    <div id="lib-list"></div>
  </div>`;
  renderExerciseList();
}

function renderExerciseList() {
  const totals = allStats(todayISO(), null);
  const q = ui.exSearch.trim().toLowerCase();
  const list = db.exercises
    .filter((e) => !q || (e.name + ' ' + e.description + ' ' + e.muscles.join(' ')).toLowerCase().includes(q))
    .sort((a, b) => !!a.archived - !!b.archived || a.name.localeCompare(b.name));
  $('#lib-list').innerHTML =
    list
      .map((e) => {
        const s = totals.get(e.id);
        return `<button class="list-item" data-action="ex-edit" data-id="${e.id}" ${e.archived ? 'style="opacity:.5"' : ''}>
        <div class="name"><span>${esc(e.name)}${e.archived ? ' <span class="muted small">(archived)</span>' : ''}</span>
          <span class="muted small">${s?.last ? esc(fmtShort(s.last)) : 'never'}</span></div>
        ${e.description ? `<div class="desc">${esc(e.description)}</div>` : ''}
        <div class="chips">${e.muscles.map((m) => `<span class="chip">${esc(m)}</span>`).join('') || '<span class="chip hot">No muscles set</span>'}</div>
      </button>`;
      })
      .join('') || '<p class="muted">No exercises found.</p>';
}

/* =====================================================================
   Data: export / import / muscle groups
   ===================================================================== */
function renderData() {
  const lastExport = db.meta.lastExport ? daysBetween(db.meta.lastExport.slice(0, 10), todayISO()) : null;
  const logged = db.workouts.filter((w) => w.entries.length);
  const first = logged.map((w) => w.date).sort()[0];
  view.innerHTML = `<div class="page">
    <h1>Data</h1>
    <div class="cal-summary">
      <div class="stat"><b>${logged.length}</b><span>workouts</span></div>
      <div class="stat"><b>${db.exercises.filter((e) => !e.archived).length}</b><span>exercises</span></div>
      <div class="stat"><b>${first ? esc(fmtShort(first)) : '—'}</b><span>first workout</span></div>
    </div>

    <h3>Backup &amp; move to a new phone</h3>
    <p class="muted small">Everything is stored only on this device. Export saves a single JSON file
      (save it to Files / iCloud Drive or AirDrop it). On a new phone, install the app and use Import.</p>
    <p class="small ${lastExport === null || lastExport > 14 ? 'never' : 'muted'}">
      ${lastExport === null ? 'Never exported.' : `Last export ${ago(lastExport)}.`}</p>
    <div class="row">
      <button class="btn primary grow" data-action="export">Export backup</button>
      <button class="btn grow" data-action="import">Import backup</button>
    </div>
    <p class="muted small" id="persist-status"></p>

    <h3>Muscle groups</h3>
    <p class="muted small">These are the groups the workout builder asks you to cover.</p>
    ${db.muscles
      .map((m) => `<div class="muscle-row"><span>${esc(m)}</span>
        <button class="del pill" data-action="muscle-del" data-m="${esc(m)}">Remove</button></div>`)
      .join('')}
    <div class="row" style="margin-top:8px">
      <input id="muscle-new" class="field grow" placeholder="Add muscle group">
      <button class="btn" data-action="muscle-add">Add</button>
    </div>

    <h3>Danger zone</h3>
    <button class="btn danger block" data-action="reset">Erase all data</button>
    <p class="muted small" style="margin-top:20px">Guimosthenics · data format v${DATA_VERSION}</p>
  </div>`;

  if (navigator.storage?.persisted) {
    navigator.storage.persisted().then((p) => {
      const el = $('#persist-status');
      if (el) el.textContent = p ? 'Storage is marked persistent.' : 'Tip: run this from the Home Screen icon so iOS keeps the data.';
    });
  }
}

async function exportData() {
  db.meta.lastExport = new Date().toISOString();
  save();
  const json = JSON.stringify({ ...db, exportedAt: db.meta.lastExport }, null, 2);
  const name = `guimosthenics-backup-${todayISO()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      toast('Backup shared');
      render();
      return;
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
    console.warn('Share failed, falling back to download', err);
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Backup downloaded');
  render();
}

async function importData(file) {
  try {
    const data = normalize(JSON.parse(await file.text()));
    const n = data.workouts.filter((w) => w.entries.length).length;
    if (!confirm(`Replace ALL current data with this backup?\n\n${plural(data.exercises.length, 'exercise')}, ${plural(n, 'workout')}.`)) return;
    db = data;
    save();
    toast('Backup imported');
    render();
  } catch (err) {
    alert('Import failed: ' + err.message);
  }
}

/* =====================================================================
   Events
   ===================================================================== */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action } = el.dataset;
  const s = ui.sheet;

  switch (action) {
    case 'tab':
      ui.view = el.dataset.view;
      history.replaceState(null, '', '#' + ui.view);
      window.scrollTo(0, 0);
      render();
      break;

    // --- workout ---
    case 'date-shift':
      ui.date = addDays(ui.date, Number(el.dataset.n));
      render();
      break;
    case 'date-today':
      ui.date = todayISO();
      render();
      break;
    case 'filter-muscle':
      ui.filterMuscle = ui.filterMuscle === el.dataset.m ? null : el.dataset.m;
      renderWorkoutParts();
      $('#all-list').scrollTop = 0;
      break;
    case 'toggle-ex':
      toggleExercise(el.dataset.id);
      break;
    case 'open-entry':
      openSheet({ type: 'entry', date: ui.date, entryId: el.dataset.id });
      break;
    case 'wk-notes':
      openSheet({ type: 'notes', date: ui.date });
      break;

    // --- sheets ---
    case 'sheet-close':
      if (s?.type === 'exercise') { ui.sheet = null; $('#sheet').hidden = $('#sheet-backdrop').hidden = true; break; }
      closeSheet();
      break;
    case 'sheet-cancel':
      ui.sheet = null;
      $('#sheet').hidden = $('#sheet-backdrop').hidden = true;
      break;
    case 'add-set': {
      const en = currentEntry();
      const last = en.sets[en.sets.length - 1];
      en.sets.push(last ? { ...last } : { reps: null, kg: null, sec: null });
      save();
      renderSheet();
      const inputs = document.querySelectorAll(`#sheet input[data-set="${en.sets.length - 1}"]`);
      if (!last) inputs[0]?.focus();
      break;
    }
    case 'copy-prev': {
      const en = currentEntry();
      const prev = previousEntry(en.exerciseId, s.date);
      en.sets = prev.entry.sets.map((x) => ({ ...x }));
      save();
      renderSheet();
      break;
    }
    case 'del-set':
      currentEntry().sets.splice(Number(el.dataset.i), 1);
      save();
      renderSheet();
      break;
    case 'entry-move': {
      const w = workoutFor(s.date);
      const i = w.entries.indexOf(currentEntry());
      const j = i + Number(el.dataset.n);
      [w.entries[i], w.entries[j]] = [w.entries[j], w.entries[i]];
      save();
      renderSheet();
      break;
    }
    case 'entry-remove': {
      const w = workoutFor(s.date);
      w.entries = w.entries.filter((x) => x.id !== s.entryId);
      closeSheet();
      break;
    }
    case 'workout-delete':
      if (confirm('Delete this whole workout and all its sets?')) {
        db.workouts = db.workouts.filter((w) => w.date !== s.date);
        closeSheet();
      }
      break;

    // --- calendar ---
    case 'cal-shift': {
      const [y, m] = ui.calMonth.split('-').map(Number);
      ui.calMonth = toISO(new Date(y, m - 1 + Number(el.dataset.n), 1)).slice(0, 7);
      render();
      break;
    }
    case 'cal-pick':
      ui.calDay = el.dataset.d;
      ui.calMonth = ui.calDay.slice(0, 7);
      render();
      break;
    case 'cal-open':
      ui.date = el.dataset.d;
      ui.view = 'workout';
      history.replaceState(null, '', '#workout');
      render();
      break;

    // --- exercise library ---
    case 'ex-new':
      openSheet({ type: 'exercise', isNew: true, draft: { id: uid(), name: '', description: '', muscles: [] } });
      $('#exf-name').focus();
      break;
    case 'ex-edit': {
      const ex = exById(el.dataset.id);
      openSheet({ type: 'exercise', isNew: false, draft: structuredClone(ex) });
      break;
    }
    case 'exf-muscle': {
      const m = el.dataset.m;
      const d = s.draft;
      d.muscles = d.muscles.includes(m) ? d.muscles.filter((x) => x !== m) : [...d.muscles, m];
      el.classList.toggle('sel', d.muscles.includes(m));
      break;
    }
    case 'exf-save': {
      const d = s.draft;
      d.name = $('#exf-name').value.trim();
      d.description = $('#exf-desc').value.trim();
      if (!d.name) { alert('Give the exercise a name.'); break; }
      if (db.exercises.some((x) => x.id !== d.id && x.name.toLowerCase() === d.name.toLowerCase())) {
        alert('An exercise with that name already exists.');
        break;
      }
      if (s.isNew) db.exercises.push(d);
      else Object.assign(exById(d.id), d);
      save();
      closeSheet();
      toast('Saved');
      break;
    }
    case 'exf-delete': {
      const ex = exById(s.draft.id);
      const used = db.workouts.some((w) => w.entries.some((x) => x.exerciseId === ex.id));
      if (used) {
        ex.archived = !ex.archived;
        if (!ex.archived) delete ex.archived;
        toast(ex.archived ? 'Archived — hidden from the builder, history kept' : 'Restored');
      } else {
        if (!confirm(`Delete ${ex.name}?`)) break;
        db.exercises = db.exercises.filter((x) => x !== ex);
        toast('Deleted');
      }
      save();
      closeSheet();
      break;
    }

    // --- data ---
    case 'export':
      exportData();
      break;
    case 'import':
      $('#import-file').click();
      break;
    case 'muscle-add': {
      const v = $('#muscle-new').value.trim();
      if (v && !db.muscles.some((m) => m.toLowerCase() === v.toLowerCase())) {
        db.muscles.push(v);
        save();
        render();
      }
      break;
    }
    case 'muscle-del': {
      const m = el.dataset.m;
      const n = db.exercises.filter((x) => x.muscles.includes(m)).length;
      if (!confirm(`Remove muscle group "${m}"?${n ? `\nIt will be removed from ${plural(n, 'exercise')}.` : ''}`)) break;
      db.muscles = db.muscles.filter((x) => x !== m);
      db.exercises.forEach((x) => (x.muscles = x.muscles.filter((y) => y !== m)));
      if (ui.filterMuscle === m) ui.filterMuscle = null;
      save();
      render();
      break;
    }
    case 'reset':
      if (confirm('Erase ALL workouts and exercises? Export a backup first if unsure.') && confirm('Really erase everything?')) {
        db = seedData();
        save();
        render();
      }
      break;
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'ex-search') {
    ui.search = t.value;
    renderWorkoutParts();
  } else if (t.id === 'lib-search') {
    ui.exSearch = t.value;
    renderExerciseList();
  } else if (t.dataset.set !== undefined) {
    currentEntry().sets[Number(t.dataset.set)][t.dataset.field] = num(t.value.replace(',', '.'));
    save();
  } else if (t.id === 'entry-notes') {
    currentEntry().notes = t.value;
    save();
  } else if (t.id === 'workout-notes') {
    const w = t.value.trim() ? ensureWorkout(ui.sheet.date) : workoutFor(ui.sheet.date);
    if (w) { w.notes = t.value; save(); }
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'wk-date' && t.value) {
    ui.date = t.value;
    render();
  } else if (t.id === 'ex-sort') {
    ui.sort = t.value;
    renderWorkoutParts();
    $('#all-list').scrollTop = 0;
  } else if (t.id === 'import-file' && t.files[0]) {
    importData(t.files[0]);
    t.value = '';
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'muscle-new') $('[data-action="muscle-add"]').click();
  if (e.key === 'Escape' && ui.sheet) $('#sheet-backdrop').click();
});

// Keep "today" correct if the app stays open past midnight.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !ui.sheet) render();
});

/* ---------- boot ---------- */
if (!localStorage.getItem(STORAGE_KEY)) save();
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
render();
