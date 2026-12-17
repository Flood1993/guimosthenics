'use strict';

/* =====================================================================
   Guimosthenics — workout planner & progress tracker (offline PWA)
   All data lives in localStorage under STORAGE_KEY as one JSON document,
   which is exactly what Export writes and Import reads:
     exercises  what can be done, and what is logged for each set
     plans      predefined workouts: exercises and their number of sets
     sessions   workouts actually done; at most one is not `done` yet
   ===================================================================== */

const STORAGE_KEY = 'guimosthenics:data';
const V1_BACKUP_KEY = 'guimosthenics:data-v1-backup';
const UNREADABLE_KEY = 'guimosthenics:data-unreadable';
const DATA_VERSION = 2;
const DEFAULT_SETS = 3;
const MAX_SETS = 20;

/** Set data logging types. */
const TYPES = {
  reps: { label: 'Reps', example: '8 pull-ups', fields: ['reps'] },
  weight: { label: 'Reps with weight', example: '8 × 80 kg squats', fields: ['reps', 'kg'] },
  time: { label: 'Time', example: '60 s plank', fields: ['sec'] },
};
const FIELDS = {
  reps: { label: 'Reps', mode: 'numeric' },
  kg: { label: 'kg', mode: 'decimal' },
  sec: { label: 'Seconds', mode: 'numeric' },
};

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
  ['Plank', 'Forearms and toes, body in a straight line. Log the hold time in seconds.', ['Core', 'Shoulders'], 'time'],
  ['Hollow body hold', 'Lower back pressed to the floor, arms and legs extended. Log seconds.', ['Core'], 'time'],
  ['Dead hang', 'Hang from the bar with active shoulders. Log seconds.', ['Forearms', 'Back'], 'time'],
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
    exercises: DEFAULT_EXERCISES.map(([name, description, muscles, type = 'reps']) => ({ id: uid(), name, description, muscles, type })),
    plans: [],
    sessions: [],
    meta: { createdAt: new Date().toISOString() },
  };
}

const isISODate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Validates stored or imported data, upgrading it from version 1 if needed. */
function normalize(d) {
  const isV1 = !!d && !Array.isArray(d.sessions) && Array.isArray(d.workouts);
  if (!d || typeof d !== 'object' || !Array.isArray(d.exercises) || !(isV1 || Array.isArray(d.sessions))) {
    throw new Error('Not a Guimosthenics backup (missing exercises/sessions).');
  }
  if (Number(d.version) > DATA_VERSION) throw new Error('This backup was made by a newer version of the app.');
  if (isV1) d = upgradeV1(d);
  let hasActive = false;
  return {
    app: 'guimosthenics',
    version: DATA_VERSION,
    muscles: Array.isArray(d.muscles) ? d.muscles.map(String) : [...DEFAULT_MUSCLES],
    exercises: d.exercises.map((e) => ({
      id: String(e.id || uid()),
      name: String(e.name || 'Unnamed'),
      description: String(e.description || ''),
      muscles: Array.isArray(e.muscles) ? e.muscles.map(String) : [],
      type: Object.hasOwn(TYPES, e.type) ? e.type : 'reps',
      ...(e.archived ? { archived: true } : {}),
    })),
    plans: (d.plans || []).map((p) => ({
      id: String(p.id || uid()),
      name: String(p.name || 'Unnamed'),
      entries: (p.entries || []).map((en) => ({
        id: String(en.id || uid()),
        exerciseId: String(en.exerciseId),
        sets: Math.min(MAX_SETS, Math.max(1, Math.round(Number(en.sets)) || DEFAULT_SETS)),
      })),
    })),
    sessions: d.sessions
      .filter((s) => isISODate(s.date))
      .map((s) => {
        const done = !!s.done || hasActive; // only one workout can be in progress
        if (!done) hasActive = true;
        return {
          id: String(s.id || uid()),
          planId: s.planId ? String(s.planId) : null,
          name: String(s.name || 'Workout'),
          date: s.date,
          done,
          notes: String(s.notes || ''),
          entries: (s.entries || []).map((en) => ({
            id: String(en.id || uid()),
            exerciseId: String(en.exerciseId),
            notes: String(en.notes || ''),
            sets: (en.sets || []).map((x) => ({ reps: num(x.reps), kg: num(x.kg), sec: num(x.sec) })),
          })),
        };
      }),
    meta: d.meta && typeof d.meta === 'object' ? d.meta : {},
  };
}

/**
 * Version 1 had one free-form workout per date and no logging types.
 * Types are guessed from what was logged. Workouts for today or later with
 * nothing logged were plans, so they become predefined workouts.
 */
function upgradeV1(d) {
  const has = (v) => num(v) !== null;
  const loggedFor = (id) => d.workouts.flatMap((w) => (w.entries || []).filter((en) => String(en.exerciseId) === String(id)).flatMap((en) => en.sets || []));
  const guessType = (e) => {
    const sets = loggedFor(e.id);
    if (sets.some((s) => num(s.kg))) return 'weight';
    if (sets.some((s) => has(s.reps))) return 'reps';
    if (sets.some((s) => has(s.sec)) || /\bseconds\b/i.test(e.description || '')) return 'time';
    return 'reps';
  };
  const plans = [];
  const sessions = [];
  for (const w of [...d.workouts].filter((x) => isISODate(x.date)).sort((a, b) => a.date.localeCompare(b.date))) {
    const entries = w.entries || [];
    const logged = (w.notes || '').trim() || entries.some((en) => (en.notes || '').trim() || (en.sets || []).some(isLogged));
    if (w.date >= todayISO() && !logged) {
      if (entries.length) {
        plans.push({ name: `Plan for ${fmtShort(w.date)}`, entries: entries.map((en) => ({ exerciseId: en.exerciseId, sets: DEFAULT_SETS })) });
      }
    } else {
      sessions.push({ ...w, name: 'Workout', done: true });
    }
  }
  return { ...d, exercises: d.exercises.map((e) => ({ ...e, type: guessType(e) })), plans, sessions };
}

function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function load() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return seedData();
  try {
    const parsed = JSON.parse(raw);
    const data = normalize(parsed);
    if (!Array.isArray(parsed.sessions)) localStorage.setItem(V1_BACKUP_KEY, raw);
    return data;
  } catch (err) {
    console.error('Could not read saved data', err);
    localStorage.setItem(UNREADABLE_KEY, raw); // the defaults are about to replace it
    alert('Saved data could not be read. Starting with defaults; restore from a backup in DB → ⚙︎.');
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
const musclesOf = (en) => exById(en.exerciseId)?.muscles ?? [];
const activeSession = () => db.sessions.find((s) => !s.done);

function isLogged(set) {
  return num(set.reps) !== null || num(set.kg) !== null || num(set.sec) !== null;
}
/** A set counts as done once it has reps or a time; a weight alone is not enough. */
const isSetDone = (set) => set.reps !== null || set.sec !== null;
const hasLog = (en) => en.sets.some(isLogged);

/** Finished sessions, newest first. Sessions on the same day keep the order they were started in. */
const pastSessions = () => db.sessions.filter((s) => s.done).reverse().sort((a, b) => b.date.localeCompare(a.date));

/** Map of muscle -> number of entries targeting it, in the order of the muscle groups list. */
function muscleCounts(entries) {
  const n = new Map();
  entries.forEach((en) => musclesOf(en).forEach((m) => n.set(m, (n.get(m) ?? 0) + 1)));
  return new Map([...db.muscles, ...n.keys()].filter((m) => n.has(m)).map((m) => [m, n.get(m)]));
}

/** How often and when each exercise was logged, relative to today. */
function allStats() {
  const stats = new Map();
  const today = todayISO();
  for (const ses of db.sessions) {
    if (!ses.done) continue;
    const diff = daysBetween(ses.date, today);
    for (const id of new Set(ses.entries.filter(hasLog).map((en) => en.exerciseId))) {
      let s = stats.get(id);
      if (!s) stats.set(id, (s = { last: null, c30: 0, c90: 0, c365: 0 }));
      if (!s.last || ses.date > s.last) s.last = ses.date;
      if (diff < 30) s.c30++;
      if (diff < 90) s.c90++;
      if (diff < 365) s.c365++;
    }
  }
  return stats;
}

/** What was logged for an exercise before `session`: in the same workout if possible, otherwise in any. */
function previousLog(exerciseId, session) {
  const at = db.sessions.indexOf(session);
  const before = pastSessions().filter(
    (s) => s !== session && (s.date < session.date || (s.date === session.date && db.sessions.indexOf(s) < at))
  );
  const find = (list) => {
    for (const s of list) {
      const entry = s.entries.find((en) => en.exerciseId === exerciseId && hasLog(en));
      if (entry) return { session: s, entry };
    }
    return null;
  };
  return (session.planId && find(before.filter((s) => s.planId === session.planId))) || find(before);
}

/** "8", "8×80kg" or "60s". */
function setLabel(s) {
  const parts = [];
  if (s.reps !== null || s.kg) parts.push(`${s.reps ?? '–'}${s.kg ? `×${s.kg}kg` : ''}`);
  if (s.sec !== null) parts.push(`${s.sec}s`);
  return parts.join(' / ') || '–';
}

function setsSummary(sets) {
  const real = sets.filter(isLogged);
  if (!real.length) return '';
  return real.map(setLabel).join(', ') + (real.every((s) => s.reps !== null && !s.kg && s.sec === null) ? ' reps' : '');
}

/** Fields to show for an entry: those of the exercise's type, plus any that already hold data. */
function fieldsFor(en) {
  const own = TYPES[exById(en.exerciseId)?.type ?? 'reps'].fields;
  return Object.keys(FIELDS).filter((f) => own.includes(f) || en.sets.some((s) => s[f] !== null));
}

/* ---------- UI state ---------- */
const VIEWS = ['workout', 'calendar', 'db'];
const ui = {
  view: VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'workout',
  dbTab: 'exercises', // exercises | workouts | settings
  open: null, // { sessionId, entryId } of the expanded exercise
  editId: null, // past session being edited from the calendar
  calMonth: todayISO().slice(0, 7),
  calDay: todayISO(),
  exSearch: '',
  sheet: null,
  // workout builder
  draft: null,
  filterMuscle: null,
  search: '',
  sort: 'gaps',
};

const view = $('#view');

function render() {
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === ui.view));
  ({ workout: renderWorkout, calendar: renderCalendar, db: renderDb })[ui.view]();
}

function go(viewName) {
  ui.view = viewName;
  history.replaceState(null, '', '#' + viewName);
  window.scrollTo(0, 0);
  render();
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 1600);
}

const chipsHTML = (muscles) => muscles.map((m) => `<span class="chip">${esc(m)}</span>`).join('');
const targetedChips = (counts) =>
  [...counts].map(([m, n]) => `<span class="mchip covered">${esc(m)}${n > 1 ? ` ×${n}` : ''}</span>`).join('');
const planLines = (p) => p.entries.map((en) => `<li><b>${en.sets} ×</b> ${esc(exName(en.exerciseId))}</li>`).join('');

/* =====================================================================
   Workout: choose a predefined workout, then log it
   ===================================================================== */
function renderWorkout() {
  const active = activeSession();
  if (active) return renderSession(active);

  const past = pastSessions();
  view.innerHTML = `<div class="page">
    <h1>Choose a workout</h1>
    ${
      db.plans.length
        ? db.plans
            .map((p) => {
              const last = past.find((s) => s.planId === p.id);
              return `<button class="list-item" data-action="session-start" data-id="${esc(p.id)}">
                <div class="name"><span>${esc(p.name)}</span><span class="start">Start ›</span></div>
                <div class="small ${last ? 'muted' : 'never'}">${last ? `Last done ${esc(fmtShort(last.date))} · ${ago(daysBetween(last.date, todayISO()))}` : 'Never done'}</div>
                <ul class="plan-lines">${planLines(p)}</ul>
                <div class="chips">${chipsHTML([...muscleCounts(p.entries).keys()])}</div>
              </button>`;
            })
            .join('')
        : `<div class="wk-empty">
            <p class="muted">You have no predefined workouts yet.<br>Create one in DB → Workouts, then start it here.</p>
            <button class="btn primary" data-action="plan-new">Create workout</button>
          </div>`
    }
  </div>`;
}

function startSession(plan) {
  db.sessions.push({
    id: uid(),
    planId: plan.id,
    name: plan.name,
    date: todayISO(),
    done: false,
    notes: '',
    entries: plan.entries.map((en) => ({
      id: uid(),
      exerciseId: en.exerciseId,
      notes: '',
      sets: Array.from({ length: en.sets }, emptySet),
    })),
  });
  save();
}

const emptySet = () => ({ reps: null, kg: null, sec: null });

/** The session on screen: the one in progress, or a past one opened from the calendar. */
const shownSession = () => (ui.view === 'calendar' ? db.sessions.find((s) => s.id === ui.editId) : activeSession());

/** Expands the first unfinished exercise when a session is first shown; after that only the user changes it. */
function openEntryId(ses) {
  if (ui.open?.sessionId !== ses.id) {
    const current = ses.done ? null : ses.entries.find((en) => !en.sets.every(isSetDone));
    ui.open = { sessionId: ses.id, entryId: current?.id ?? null };
  }
  return ui.open.entryId;
}

function renderSession(ses) {
  const openId = openEntryId(ses);
  view.innerHTML = `<div class="page">
    <div class="sess-head">
      <div class="row">
        ${ses.done ? '<button class="pill" data-action="session-close">‹ Back</button>' : ''}
        <h2 class="grow">${esc(ses.name)}</h2>
        <label class="pill date-label"><span>${esc(fmtLong(ses.date))}</span>
          <input type="date" id="ses-date" value="${ses.date}" max="${todayISO()}" aria-label="Workout date"></label>
      </div>
      <div class="row"><div class="progress grow"><div id="ses-bar"></div></div><span id="ses-count" class="small muted"></span></div>
    </div>
    ${ses.entries.map((en, i) => entryHTML(ses, en, i, en.id === openId)).join('')}
    <label class="lbl" for="ses-notes">Workout notes</label>
    <textarea id="ses-notes" class="field" placeholder="Energy, sleep, bodyweight, location…">${esc(ses.notes)}</textarea>
    <div class="sheet-actions">
      <button class="btn danger" data-action="session-delete">${ses.done ? 'Delete' : 'Discard'}</button>
      ${ses.done ? '<button class="btn primary" data-action="session-close">Done</button>' : '<button class="btn" id="ses-finish" data-action="session-finish">Finish workout</button>'}
    </div>
  </div>`;
  updateSession(ses);
}

function entryHTML(ses, en, i, open) {
  const head = `<button class="entry-head" data-action="entry-toggle" data-id="${esc(en.id)}" aria-expanded="${open}">
      <span class="entry-n"></span>
      <span class="grow"><b>${esc(exName(en.exerciseId))}</b><span class="entry-sum"></span></span>
      <span class="entry-count muted small"></span>
    </button>`;
  if (!open) return `<section class="entry" data-entry="${esc(en.id)}">${head}</section>`;

  const ex = exById(en.exerciseId);
  const prev = previousLog(en.exerciseId, ses);
  const fields = fieldsFor(en);
  const next = ses.entries[i + 1];
  const rows = en.sets
    .map((set, k) => {
      const last = prev?.entry.sets[k];
      const canCopy = last && fields.some((f) => last[f] !== null);
      return `<tr data-row="${k}">
        <td>${k + 1}</td>
        ${fields
          .map((f) => `<td><input inputmode="${FIELDS[f].mode}" autocomplete="off" data-set="${k}" data-field="${f}" value="${set[f] ?? ''}" aria-label="Set ${k + 1}, ${FIELDS[f].label}"></td>`)
          .join('')}
        <td class="last">${canCopy ? `<button class="pill" data-action="copy-last" data-i="${k}" aria-label="Use last time's value for set ${k + 1}: ${esc(setLabel(last))}">${esc(setLabel(last))}</button>` : '<span class="muted">–</span>'}</td>
      </tr>`;
    })
    .join('');
  return `<section class="entry open" data-entry="${esc(en.id)}">${head}
    <div class="entry-body">
      ${ex?.description ? `<p class="muted small">${esc(ex.description)}</p>` : ''}
      <div class="chips">${chipsHTML(musclesOf(en))}</div>
      <div class="prev">${
        prev
          ? `Last time (${esc(fmtShort(prev.session.date))}${prev.session.planId === ses.planId ? '' : `, in ${esc(prev.session.name)}`}): <b>${esc(setsSummary(prev.entry.sets))}</b>${prev.entry.notes ? `<br><span class="muted">${esc(prev.entry.notes)}</span>` : ''}`
          : '<span class="muted">First time logging this exercise.</span>'
      }</div>
      <table class="sets">
        <thead><tr><th>Set</th>${fields.map((f) => `<th>${FIELDS[f].label}</th>`).join('')}<th>Last time</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="row">
        <button class="btn" data-action="set-remove" ${en.sets.length ? '' : 'disabled'}>− Set</button>
        <button class="btn" data-action="set-add">+ Set</button>
        ${next ? `<button class="btn primary grow next" data-action="entry-toggle" data-id="${esc(next.id)}">Next: ${esc(exName(next.exerciseId))}</button>` : ''}
      </div>
      <label class="lbl" for="entry-notes">Notes</label>
      <textarea id="entry-notes" class="field" placeholder="Grip, tempo, how it felt…">${esc(en.notes)}</textarea>
    </div>
  </section>`;
}

/** Refreshes progress in place, so typing in a set keeps its focus. */
function updateSession(ses) {
  let done = 0;
  let total = 0;
  ses.entries.forEach((en, i) => {
    const el = view.querySelectorAll('.entry')[i];
    const n = en.sets.filter(isSetDone).length;
    const complete = en.sets.length > 0 && n === en.sets.length;
    done += n;
    total += en.sets.length;
    el.classList.toggle('complete', complete);
    $('.entry-n', el).textContent = complete ? '✓' : i + 1;
    $('.entry-sum', el).textContent = setsSummary(en.sets);
    $('.entry-count', el).textContent = `${n}/${plural(en.sets.length, 'set')}`;
    el.querySelectorAll('[data-row]').forEach((row, k) => row.classList.toggle('filled', isSetDone(en.sets[k])));
  });
  $('#ses-count').textContent = `${done}/${plural(total, 'set')}`;
  $('#ses-bar').style.width = `${total ? (done / total) * 100 : 0}%`;
  $('#ses-finish')?.classList.toggle('primary', done === total);
}

/** The expanded entry of the session on screen. */
function openEntry() {
  const ses = shownSession();
  return ses.entries.find((en) => en.id === openEntryId(ses));
}

function toggleEntry(id) {
  const ses = shownSession();
  ui.open = { sessionId: ses.id, entryId: openEntryId(ses) === id ? null : id };
  render();
  $('.entry.open')?.scrollIntoView({ block: 'start' });
}

function finishSession() {
  const ses = activeSession();
  const sets = ses.entries.flatMap((en) => en.sets);
  const missing = sets.filter((s) => !isSetDone(s)).length;
  if (!sets.some(isLogged)) {
    alert('Nothing is logged yet. Log at least one set, or use Discard.');
    return;
  }
  if (missing && !confirm(`${plural(missing, 'set')} not logged. Finish anyway?`)) return;
  ses.done = true;
  ui.open = null;
  save();
  go('workout');
  toast('Workout saved');
}

function deleteSession() {
  const ses = shownSession();
  const logged = ses.notes.trim() || ses.entries.some((en) => hasLog(en) || en.notes.trim());
  if ((ses.done || logged) && !confirm(`${ses.done ? 'Delete' : 'Discard'} this workout and everything logged in it?`)) return;
  db.sessions = db.sessions.filter((s) => s !== ses);
  ui.open = ui.editId = null;
  save();
  render();
}

/* =====================================================================
   Calendar
   ===================================================================== */
function renderCalendar() {
  const editing = ui.editId && shownSession();
  if (editing) return renderSession(editing);

  const [y, m] = ui.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday-first
  const gridStart = toISO(new Date(y, m - 1, 1 - startOffset));
  const today = todayISO();
  const done = db.sessions.filter((s) => s.done);
  const exercisesOn = new Map();
  done.forEach((s) => exercisesOn.set(s.date, (exercisesOn.get(s.date) ?? 0) + s.entries.length));

  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    if (i >= 35 && d.slice(0, 7) !== ui.calMonth) break;
    const has = exercisesOn.has(d);
    const cls = ['cal-day', d.slice(0, 7) !== ui.calMonth && 'out', has && 'has', d === today && 'today', d === ui.calDay && 'picked']
      .filter(Boolean)
      .join(' ');
    cells += `<button class="${cls}" data-action="cal-pick" data-d="${d}">${Number(d.slice(8))}${has ? `<span class="dot">${exercisesOn.get(d)} ex</span>` : ''}</button>`;
  }

  const month = done.filter((s) => s.date.startsWith(ui.calMonth));
  const monthSets = month.reduce((n, s) => n + s.entries.reduce((k, en) => k + en.sets.filter(isLogged).length, 0), 0);
  const last30 = done.filter((s) => daysBetween(s.date, today) >= 0 && daysBetween(s.date, today) < 30).length;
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
      <div class="stat"><b>${month.length}</b><span>workouts this month</span></div>
      <div class="stat"><b>${monthSets}</b><span>sets this month</span></div>
      <div class="stat"><b>${last30}</b><span>workouts, last 30d</span></div>
    </div>
    <h3>${esc(fmtLong(ui.calDay))}</h3>
    ${done.filter((s) => s.date === ui.calDay).map(pastSessionHTML).join('') || '<p class="muted">No workout logged.</p>'}
  </div>`;
}

function pastSessionHTML(s) {
  const counts = muscleCounts(s.entries);
  return `<div class="row past-head"><h2 class="grow">${esc(s.name)}</h2>
      <button class="pill" data-action="session-edit" data-id="${esc(s.id)}">Edit</button></div>
    <div class="chips" style="margin-bottom:10px">${db.muscles.map((m) => `<span class="chip ${counts.has(m) ? 'sel' : ''}">${esc(m)}</span>`).join('')}</div>
    ${s.notes.trim() ? `<div class="day-entry"><div class="notes" style="margin:0">${esc(s.notes)}</div></div>` : ''}
    ${s.entries
      .map(
        (en) => `<div class="day-entry">
          <div class="name">${esc(exName(en.exerciseId))}</div>
          <div class="sets-line ${hasLog(en) ? '' : 'muted'}">${esc(setsSummary(en.sets) || 'No sets logged')}</div>
          ${en.notes.trim() ? `<div class="notes">${esc(en.notes)}</div>` : ''}
        </div>`
      )
      .join('')}`;
}

/* =====================================================================
   DB: exercises, predefined workouts, and backup/settings
   ===================================================================== */
function renderDb() {
  if (ui.draft) return ui.draft.step === 'arrange' ? renderArrange() : renderPick();
  const tab = (id, label) => `<button class="${ui.dbTab === id ? 'on' : ''}" data-action="db-tab" data-tab="${id}" aria-pressed="${ui.dbTab === id}">${label}</button>`;
  view.innerHTML = `<div class="page">
    <div class="row db-nav">
      <div class="segmented grow">${tab('exercises', 'Exercises')}${tab('workouts', 'Workouts')}</div>
      <button class="icon-btn ${ui.dbTab === 'settings' ? 'on' : ''}" data-action="db-tab" data-tab="settings" aria-label="Backup and muscle groups">⚙︎</button>
    </div>
    <div id="db-body"></div>
  </div>`;
  ({ exercises: renderExercises, workouts: renderPlans, settings: renderSettings })[ui.dbTab]($('#db-body'));
}

function renderExercises(el) {
  el.innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <input type="search" id="lib-search" class="field grow" placeholder="Search name, description, muscle…" value="${esc(ui.exSearch)}">
      <button class="btn primary" data-action="ex-new">+ New</button>
    </div>
    <div id="lib-list"></div>`;
  renderExerciseList();
}

const matches = (e, q) => (e.name + ' ' + e.description + ' ' + e.muscles.join(' ')).toLowerCase().includes(q.trim().toLowerCase());

function renderExerciseList() {
  const stats = allStats();
  const list = db.exercises
    .filter((e) => matches(e, ui.exSearch))
    .sort((a, b) => !!a.archived - !!b.archived || a.name.localeCompare(b.name));
  $('#lib-list').innerHTML =
    list
      .map((e) => {
        const s = stats.get(e.id);
        return `<button class="list-item" data-action="ex-edit" data-id="${esc(e.id)}" ${e.archived ? 'style="opacity:.5"' : ''}>
        <div class="name"><span>${esc(e.name)}${e.archived ? ' <span class="muted small">(archived)</span>' : ''}</span>
          <span class="muted small">${s ? esc(fmtShort(s.last)) : 'never'}</span></div>
        ${e.description ? `<div class="desc">${esc(e.description)}</div>` : ''}
        <div class="chips"><span class="chip type">${TYPES[e.type].label}</span>${chipsHTML(e.muscles) || '<span class="chip hot">No muscles set</span>'}</div>
      </button>`;
      })
      .join('') || '<p class="muted">No exercises found.</p>';
}

function renderPlans(el) {
  el.innerHTML = `
    <button class="btn primary block" data-action="plan-new" style="margin-bottom:12px">+ New workout</button>
    ${
      db.plans
        .map(
          (p) => `<button class="list-item" data-action="plan-edit" data-id="${esc(p.id)}">
            <div class="name"><span>${esc(p.name)}</span><span class="muted small">${plural(p.entries.reduce((n, en) => n + en.sets, 0), 'set')}</span></div>
            <ul class="plan-lines">${planLines(p)}</ul>
            <div class="chips">${chipsHTML([...muscleCounts(p.entries).keys()])}</div>
          </button>`
        )
        .join('') || '<p class="muted">No workouts yet. A workout is a list of exercises, with a number of sets for each.</p>'
    }`;
}

/* =====================================================================
   Workout builder (DB → Workouts): step 1 picks exercises, step 2 sets the
   name, number of sets and order.
   ui.draft = { planId, step, name, entries, original }. The predefined
   workout is not touched until the draft is saved.
   ===================================================================== */
function startDraft(plan) {
  const entries = structuredClone(plan?.entries ?? []);
  const name = plan?.name ?? '';
  ui.draft = { planId: plan?.id ?? null, step: plan ? 'arrange' : 'pick', name, entries, original: JSON.stringify([name, entries]) };
  ui.filterMuscle = null;
  ui.search = '';
}

function cancelDraft() {
  const d = ui.draft;
  if (JSON.stringify([d.name, d.entries]) !== d.original && !confirm('Discard your changes to this workout?')) return;
  ui.draft = null;
  render();
}

function saveDraft() {
  const { planId, entries } = ui.draft;
  const name = ui.draft.name.trim();
  if (!name) {
    toast('Give the workout a name');
    $('#draft-name').focus();
    return;
  }
  if (db.plans.some((p) => p.id !== planId && p.name.toLowerCase() === name.toLowerCase())) {
    alert('A workout with that name already exists.');
    return;
  }
  if (planId) Object.assign(db.plans.find((p) => p.id === planId), { name, entries });
  else db.plans.push({ id: uid(), name, entries });
  save();
  ui.draft = null;
  ui.dbTab = 'workouts';
  render();
  toast('Workout saved');
}

function draftHeadHTML(step) {
  return `<div class="draft-head">
    <button class="pill" data-action="draft-cancel">Cancel</button>
    <b class="draft-title">${ui.draft.planId ? 'Edit workout' : 'Create workout'}</b>
    <span class="muted small">Step ${step} of 2</span>
  </div>`;
}

/* ---------- step 1: pick ---------- */
function renderPick() {
  view.innerHTML = `
    <div class="wk">
      <div class="wk-top">
        ${draftHeadHTML(1)}
        <div class="coverage-head"><span id="cov-count" class="muted"></span></div>
        <div id="coverage" class="coverage"></div>
      </div>
      <div class="cols">
        <section class="col">
          <div class="col-h"><span>Selected</span><span id="sel-count"></span></div>
          <div id="sel-list" class="col-body"></div>
        </section>
        <section class="col">
          <div class="col-h"><span>All exercises</span><button class="pill" data-action="ex-new">+ New</button></div>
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
      <div class="wk-foot">
        <button class="btn primary grow" id="pick-next" data-action="draft-step" data-step="arrange">Next: sets and order</button>
      </div>
    </div>`;
  $('#ex-sort').value = ui.sort;
  renderPickParts();
}

function renderPickParts() {
  const { entries } = ui.draft;
  const counts = muscleCounts(entries);
  const stats = allStats();

  // Muscle overview
  $('#cov-count').innerHTML = `Muscles targeted: <b style="color:var(--text)">${db.muscles.filter((m) => counts.has(m)).length}/${db.muscles.length}</b>${ui.filterMuscle ? ` · filtering ${esc(ui.filterMuscle)}` : ''}`;
  $('#coverage').innerHTML = db.muscles
    .map((m) => {
      const n = counts.get(m);
      return `<button class="mchip ${n ? 'covered' : ''} ${ui.filterMuscle === m ? 'filter' : ''}" data-action="filter-muscle" data-m="${esc(m)}">${n ? '✓ ' : ''}${esc(m)}${n > 1 ? ` ×${n}` : ''}</button>`;
    })
    .join('');

  // Selected column
  $('#sel-count').textContent = entries.length || '';
  $('#pick-next').disabled = !entries.length;
  $('#sel-list').innerHTML = entries.length
    ? entries
        .map(
          (en) => `<button class="card" data-action="toggle-ex" data-id="${esc(en.exerciseId)}" aria-label="Remove ${esc(exName(en.exerciseId))}">
            <div class="name"><span>${esc(exName(en.exerciseId))}</span><span class="muted">×</span></div>
            <div class="chips">${chipsHTML(musclesOf(en))}</div>
          </button>`
        )
        .join('')
    : `<div class="empty">Tap the exercises you want in this workout on the right.<br><br>Muscles with a dashed outline aren't targeted yet.</div>`;

  // All exercises column
  const selectedIds = new Set(entries.map((e) => e.exerciseId));
  const uncovered = db.muscles.filter((m) => !counts.has(m));
  const list = db.exercises.filter((e) => !e.archived && matches(e, ui.search) && (!ui.filterMuscle || e.muscles.includes(ui.filterMuscle)));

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
          return `<button class="card ${isSel ? 'is-sel' : ''}" data-action="toggle-ex" data-id="${esc(e.id)}">
            <div class="name"><span>${esc(e.name)}</span>${isSel ? '<span class="check">✓</span>' : ''}</div>
            ${e.description ? `<div class="desc">${esc(e.description)}</div>` : ''}
            <div class="chips">${e.muscles.map((m) => `<span class="chip ${uncovered.includes(m) ? 'hot' : ''}">${esc(m)}</span>`).join('')}</div>
            <div class="meta">${s ? `Last: <b>${esc(fmtShort(s.last))}</b> · ${ago(daysBetween(s.last, todayISO()))}` : '<span class="never">Never done</span>'}</div>
            <div class="counts">
              <span><b>${s?.c30 ?? 0}</b>30d</span><span><b>${s?.c90 ?? 0}</b>90d</span><span><b>${s?.c365 ?? 0}</b>1y</span>
            </div>
          </button>`;
        })
        .join('')
    : `<div class="empty">No exercises match.</div>`;
}

function toggleExercise(exId) {
  const { entries } = ui.draft;
  const i = entries.findIndex((en) => en.exerciseId === exId);
  if (i >= 0) entries.splice(i, 1);
  else entries.push({ id: uid(), exerciseId: exId, sets: DEFAULT_SETS });
  const scroll = [$('#sel-list').scrollTop, $('#all-list').scrollTop];
  renderPickParts();
  [$('#sel-list').scrollTop, $('#all-list').scrollTop] = scroll;
}

/* ---------- step 2: sets and order ---------- */
const sharedMuscles = (a, b) => musclesOf(a).filter((m) => musclesOf(b).includes(m));

function renderArrange() {
  const { entries, name, planId } = ui.draft;
  view.innerHTML = `
    <div class="wk">
      <div class="wk-top">
        ${draftHeadHTML(2)}
        <input id="draft-name" class="field" value="${esc(name)}" placeholder="Workout name, e.g. Full body A" aria-label="Workout name">
        <div class="coverage">${targetedChips(muscleCounts(entries))}</div>
        <div class="order-status"><span id="order-msg" role="status"></span>
          <button class="pill" id="order-suggest" data-action="draft-suggest">Suggest order</button></div>
      </div>
      <div class="col-body wk-list">
        <div id="order-list">
        ${entries
          .map((en) => {
            const n = esc(exName(en.exerciseId));
            return `<div class="card order-card" data-id="${esc(en.id)}">
              <span class="drag" aria-hidden="true">☰</span>
              <div class="order-main">
                <div class="name"><span><span class="order-n"></span>${n}</span></div>
                <div class="chips">${musclesOf(en).map((m) => `<span class="chip" data-m="${esc(m)}">${esc(m)}</span>`).join('')}</div>
                <div class="order-warn" hidden></div>
                <div class="row">
                  <button class="icon-btn" data-action="draft-sets" data-n="-1" aria-label="Fewer sets of ${n}">−</button>
                  <span class="set-n"></span>
                  <button class="icon-btn" data-action="draft-sets" data-n="1" aria-label="More sets of ${n}">+</button>
                  <span class="grow"></span>
                  <button class="icon-btn" data-action="draft-move" data-n="-1" aria-label="Move ${n} up">↑</button>
                  <button class="icon-btn" data-action="draft-move" data-n="1" aria-label="Move ${n} down">↓</button>
                </div>
              </div>
            </div>`;
          })
          .join('')}
        </div>
        ${planId ? '<button class="btn danger block" data-action="plan-delete">Delete workout</button>' : ''}
      </div>
      <div class="wk-foot">
        <button class="btn" data-action="draft-step" data-step="pick">${planId ? 'Edit exercises' : 'Back'}</button>
        <button class="btn primary grow" data-action="draft-save">Save workout</button>
      </div>
    </div>`;
  updateArrange();
}

/** Refreshes numbers and warnings in place, so a card being dragged stays in the DOM. */
function updateArrange() {
  const { entries } = ui.draft;
  let overlaps = 0;
  [...$('#order-list').children].forEach((card, i) => {
    const shared = i ? sharedMuscles(entries[i], entries[i - 1]) : [];
    if (shared.length) overlaps++;
    $('.order-n', card).textContent = `${i + 1}. `;
    $('.set-n', card).textContent = plural(entries[i].sets, 'set');
    card.classList.toggle('overlap', shared.length > 0);
    card.querySelectorAll('.chip').forEach((c) => c.classList.toggle('hot', shared.includes(c.dataset.m)));
    const warn = $('.order-warn', card);
    warn.hidden = !shared.length;
    warn.textContent = shared.length ? `⚠ ${shared.join(', ')} again, right after ${exName(entries[i - 1].exerciseId)}` : '';
    $('[data-action="draft-sets"][data-n="-1"]', card).disabled = entries[i].sets <= 1;
    $('[data-action="draft-sets"][data-n="1"]', card).disabled = entries[i].sets >= MAX_SETS;
    $('[data-action="draft-move"][data-n="-1"]', card).disabled = i === 0;
    $('[data-action="draft-move"][data-n="1"]', card).disabled = i === entries.length - 1;
  });
  const msg = $('#order-msg');
  msg.textContent = overlaps ? `⚠ Same muscle back to back: ${plural(overlaps, 'time')}` : '✓ No muscle is worked twice in a row';
  msg.className = overlaps ? 'never' : 'order-ok';
  $('#order-suggest').hidden = !overlaps;
}

/** Swaps an entry with its neighbour. Moves the neighbour's card, so the moved one keeps focus and pointer. */
function moveInDraft(card, delta) {
  const { entries } = ui.draft;
  const i = entries.findIndex((en) => en.id === card.dataset.id);
  const j = i + delta;
  if (j < 0 || j >= entries.length) return;
  [entries[i], entries[j]] = [entries[j], entries[i]];
  if (delta < 0) card.after(card.previousElementSibling);
  else card.before(card.nextElementSibling);
  updateArrange();
}

/** Cost of an order: fewest back-to-back overlaps first, then fewest shared muscles. */
function orderCost(entries) {
  let cost = 0;
  for (let i = 1; i < entries.length; i++) {
    const n = sharedMuscles(entries[i], entries[i - 1]).length;
    if (n) cost += 1000 + n;
  }
  return cost;
}

/** Improves the current order, and a greedy order from each exercise, by moving one exercise at a time. */
function suggestOrder(entries) {
  const starts = [entries];
  for (const first of entries) {
    const order = [first];
    const left = entries.filter((en) => en !== first);
    while (left.length) {
      const last = order[order.length - 1];
      let best = 0;
      left.forEach((en, i) => {
        if (sharedMuscles(en, last).length < sharedMuscles(left[best], last).length) best = i;
      });
      order.push(...left.splice(best, 1));
    }
    starts.push(order);
  }

  let best = entries;
  for (let order of starts) {
    for (let improved = true; improved; ) {
      improved = false;
      for (let i = 0; i < order.length; i++) {
        for (let j = 0; j < order.length; j++) {
          const next = [...order];
          next.splice(j, 0, ...next.splice(i, 1));
          if (orderCost(next) < orderCost(order)) {
            order = next;
            improved = true;
          }
        }
      }
    }
    if (orderCost(order) < orderCost(best)) best = order;
  }
  return best;
}

// Drag by the handle: the card swaps places as the pointer passes the middle of its neighbours.
let dragCard = null;
document.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.drag');
  if (!handle || !e.isPrimary || e.button !== 0) return;
  e.preventDefault();
  dragCard = handle.closest('.order-card');
  dragCard.classList.add('dragging');
});
document.addEventListener('pointermove', (e) => {
  if (!dragCard || !e.isPrimary) return;
  if (!dragCard.isConnected) return endDrag();
  const list = dragCard.closest('.col-body');
  const box = list.getBoundingClientRect();
  if (e.clientY < box.top + 40) list.scrollTop -= 10;
  else if (e.clientY > box.bottom - 40) list.scrollTop += 10;
  const middle = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
  while (dragCard.previousElementSibling && e.clientY < middle(dragCard.previousElementSibling)) moveInDraft(dragCard, -1);
  while (dragCard.nextElementSibling && e.clientY > middle(dragCard.nextElementSibling)) moveInDraft(dragCard, 1);
});
function endDrag() {
  dragCard?.classList.remove('dragging');
  dragCard = null;
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);

/* =====================================================================
   Exercise sheet
   ===================================================================== */
function openExerciseSheet(exercise) {
  ui.sheet = { isNew: !exercise, draft: exercise ? structuredClone(exercise) : { id: uid(), name: '', description: '', muscles: [], type: 'reps' } };
  $('#sheet').innerHTML = exerciseSheetHTML(ui.sheet);
  $('#sheet').hidden = $('#sheet-backdrop').hidden = false;
  $('#sheet').scrollTop = 0;
  if (!exercise) $('#exf-name').focus();
}

function closeSheet() {
  ui.sheet = null;
  $('#sheet').hidden = $('#sheet-backdrop').hidden = true;
}

function exerciseUse(id) {
  const uses = (x) => x.entries.some((en) => en.exerciseId === id);
  return { plans: db.plans.filter(uses).length, sessions: db.sessions.filter(uses).length };
}

function exerciseSheetHTML(s) {
  const d = s.draft;
  const use = exerciseUse(d.id);
  const muscles = [...new Set([...db.muscles, ...d.muscles])];
  return `<div class="grab"></div>
    <h2>${s.isNew ? 'New exercise' : 'Edit exercise'}</h2>
    <label class="lbl" for="exf-name">Name</label>
    <input id="exf-name" class="field" value="${esc(d.name)}" placeholder="e.g. Archer push-up">
    <label class="lbl" for="exf-desc">Description</label>
    <textarea id="exf-desc" class="field" placeholder="Technique cues, progression, equipment…">${esc(d.description)}</textarea>
    <label class="lbl">Targeted muscles</label>
    <div class="chips" id="exf-muscles">${muscles
      .map((m) => `<button class="chip big ${d.muscles.includes(m) ? 'sel' : ''}" data-action="exf-muscle" data-m="${esc(m)}" aria-pressed="${d.muscles.includes(m)}">${esc(m)}</button>`)
      .join('')}</div>
    <label class="lbl">What to log for each set</label>
    <div class="types">${Object.entries(TYPES)
      .map(
        ([id, t]) => `<label><input type="radio" name="exf-type" value="${id}" ${d.type === id ? 'checked' : ''}>
          <span class="grow">${t.label}</span><span class="muted small">${t.example}</span></label>`
      )
      .join('')}</div>
    ${!s.isNew ? `<p class="muted small" style="margin-top:14px">In ${plural(use.plans, 'predefined workout')}, done in ${plural(use.sessions, 'session')}.</p>` : ''}
    <div class="sheet-actions">
      ${!s.isNew ? `<button class="btn danger" data-action="exf-delete">${d.archived ? 'Restore' : use.plans || use.sessions ? 'Archive' : 'Delete'}</button>` : ''}
      <button class="btn" data-action="sheet-close">Cancel</button>
      <button class="btn primary" data-action="exf-save">Save</button>
    </div>`;
}

function saveExercise() {
  const { draft: d, isNew } = ui.sheet;
  d.name = $('#exf-name').value.trim();
  d.description = $('#exf-desc').value.trim();
  d.type = $('[name="exf-type"]:checked').value;
  if (!d.name) return alert('Give the exercise a name.');
  if (db.exercises.some((x) => x.id !== d.id && x.name.toLowerCase() === d.name.toLowerCase())) {
    return alert('An exercise with that name already exists.');
  }
  if (isNew) {
    db.exercises.push(d);
    if (ui.draft) ui.draft.entries.push({ id: uid(), exerciseId: d.id, sets: DEFAULT_SETS }); // created from the builder
  } else {
    Object.assign(exById(d.id), d);
  }
  save();
  closeSheet();
  render();
  toast('Saved');
}

function deleteExercise() {
  const ex = exById(ui.sheet.draft.id);
  const use = exerciseUse(ex.id);
  if (ex.archived) {
    delete ex.archived;
    toast('Restored');
  } else if (use.plans || use.sessions) {
    ex.archived = true;
    toast('Archived: hidden when creating workouts');
  } else {
    if (!confirm(`Delete ${ex.name}?`)) return;
    db.exercises = db.exercises.filter((x) => x !== ex);
    toast('Deleted');
  }
  save();
  closeSheet();
  render();
}

/* =====================================================================
   DB → ⚙︎: export / import / muscle groups
   ===================================================================== */
function renderSettings(el) {
  const lastExport = db.meta.lastExport ? daysBetween(db.meta.lastExport.slice(0, 10), todayISO()) : null;
  const done = db.sessions.filter((s) => s.done);
  const first = done.map((s) => s.date).sort()[0];
  el.innerHTML = `
    <div class="cal-summary">
      <div class="stat"><b>${done.length}</b><span>workouts done</span></div>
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
    <p class="muted small">These are the groups you can target when creating exercises and workouts.</p>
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
    <p class="muted small" style="margin-top:20px">Guimosthenics · data format v${DATA_VERSION}</p>`;

  if (navigator.storage?.persisted) {
    navigator.storage.persisted().then((p) => {
      const status = $('#persist-status');
      if (status) status.textContent = p ? 'Storage is marked persistent.' : 'Tip: run this from the Home Screen icon so iOS keeps the data.';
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

function replaceData(data) {
  db = data;
  ui.draft = ui.open = ui.editId = null;
  save();
  render();
}

async function importData(file) {
  try {
    const data = normalize(JSON.parse(await file.text()));
    const n = data.sessions.filter((s) => s.done).length;
    if (!confirm(`Replace ALL current data with this backup?\n\n${plural(data.exercises.length, 'exercise')}, ${plural(data.plans.length, 'predefined workout')}, ${plural(n, 'workout')} done.`)) return;
    replaceData(data);
    toast('Backup imported');
  } catch (err) {
    alert('Import failed: ' + err.message);
  }
}

/* =====================================================================
   Events
   ===================================================================== */
const actions = {
  tab: (el) => {
    ui.editId = null;
    go(el.dataset.view);
  },

  // --- workout in progress, or a past one being edited ---
  'session-start': (el) => {
    startSession(db.plans.find((p) => p.id === el.dataset.id));
    go('workout');
  },
  'session-finish': finishSession,
  'session-delete': deleteSession,
  'session-edit': (el) => {
    ui.editId = el.dataset.id;
    go('calendar');
  },
  'session-close': () => {
    ui.calDay = shownSession().date;
    ui.calMonth = ui.calDay.slice(0, 7);
    ui.editId = null;
    go('calendar');
  },
  'entry-toggle': (el) => toggleEntry(el.dataset.id),
  'set-add': () => {
    openEntry().sets.push(emptySet());
    save();
    render();
  },
  'set-remove': () => {
    const { sets } = openEntry();
    if (isLogged(sets.at(-1)) && !confirm(`Remove set ${sets.length} (${setLabel(sets.at(-1))})?`)) return;
    sets.pop();
    save();
    render();
  },
  'copy-last': (el) => {
    const i = Number(el.dataset.i);
    const en = openEntry();
    const last = previousLog(en.exerciseId, shownSession()).entry.sets[i];
    fieldsFor(en).forEach((f) => (en.sets[i][f] = last[f]));
    save();
    render();
  },

  // --- calendar ---
  'cal-shift': (el) => {
    const [y, m] = ui.calMonth.split('-').map(Number);
    ui.calMonth = toISO(new Date(y, m - 1 + Number(el.dataset.n), 1)).slice(0, 7);
    render();
  },
  'cal-pick': (el) => {
    ui.calDay = el.dataset.d;
    ui.calMonth = ui.calDay.slice(0, 7);
    render();
  },

  // --- DB: exercises ---
  'db-tab': (el) => {
    ui.dbTab = el.dataset.tab;
    go('db');
  },
  'ex-new': () => openExerciseSheet(null),
  'ex-edit': (el) => openExerciseSheet(exById(el.dataset.id)),
  'exf-muscle': (el) => {
    const { m } = el.dataset;
    const d = ui.sheet.draft;
    d.muscles = d.muscles.includes(m) ? d.muscles.filter((x) => x !== m) : [...d.muscles, m];
    el.classList.toggle('sel', d.muscles.includes(m));
    el.setAttribute('aria-pressed', d.muscles.includes(m));
  },
  'exf-save': saveExercise,
  'exf-delete': deleteExercise,
  'sheet-close': closeSheet,

  // --- DB: predefined workouts ---
  'plan-new': () => {
    if (!ui.draft) startDraft(null); // otherwise resume the one being built
    ui.dbTab = 'workouts';
    go('db');
  },
  'plan-edit': (el) => {
    startDraft(db.plans.find((p) => p.id === el.dataset.id));
    render();
  },
  'plan-delete': () => {
    if (!confirm('Delete this predefined workout? Sessions already logged stay in the calendar.')) return;
    db.plans = db.plans.filter((p) => p.id !== ui.draft.planId);
    ui.draft = null;
    save();
    render();
  },
  'filter-muscle': (el) => {
    ui.filterMuscle = ui.filterMuscle === el.dataset.m ? null : el.dataset.m;
    renderPickParts();
    $('#all-list').scrollTop = 0;
  },
  'toggle-ex': (el) => toggleExercise(el.dataset.id),
  'draft-step': (el) => {
    ui.draft.step = el.dataset.step;
    render();
  },
  'draft-sets': (el) => {
    ui.draft.entries.find((en) => en.id === el.closest('.order-card').dataset.id).sets += Number(el.dataset.n);
    updateArrange();
  },
  'draft-move': (el) => {
    const card = el.closest('.order-card');
    moveInDraft(card, Number(el.dataset.n));
    card.scrollIntoView({ block: 'nearest' });
  },
  'draft-suggest': () => {
    const order = suggestOrder(ui.draft.entries);
    if (order === ui.draft.entries) return toast('No better order found for these exercises');
    ui.draft.entries = order;
    renderArrange();
  },
  'draft-cancel': cancelDraft,
  'draft-save': saveDraft,

  // --- DB: backup and settings ---
  export: exportData,
  import: () => $('#import-file').click(),
  'muscle-add': () => {
    const v = $('#muscle-new').value.trim();
    if (!v || db.muscles.some((m) => m.toLowerCase() === v.toLowerCase())) return;
    db.muscles.push(v);
    save();
    render();
  },
  'muscle-del': (el) => {
    const { m } = el.dataset;
    const n = db.exercises.filter((x) => x.muscles.includes(m)).length;
    if (!confirm(`Remove muscle group "${m}"?${n ? `\nIt will be removed from ${plural(n, 'exercise')}.` : ''}`)) return;
    db.muscles = db.muscles.filter((x) => x !== m);
    db.exercises.forEach((x) => (x.muscles = x.muscles.filter((y) => y !== m)));
    save();
    render();
  },
  reset: () => {
    if (!confirm('Erase ALL workouts and exercises? Export a backup first if unsure.') || !confirm('Really erase everything?')) return;
    replaceData(seedData());
    localStorage.removeItem(V1_BACKUP_KEY);
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (el && !el.disabled) actions[el.dataset.action](el);
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'ex-search') {
    ui.search = t.value;
    renderPickParts();
  } else if (t.id === 'lib-search') {
    ui.exSearch = t.value;
    renderExerciseList();
  } else if (t.id === 'draft-name') {
    ui.draft.name = t.value;
  } else if (t.dataset.set !== undefined) {
    openEntry().sets[Number(t.dataset.set)][t.dataset.field] = num(t.value.trim().replace(',', '.'));
    save();
    updateSession(shownSession());
  } else if (t.id === 'entry-notes') {
    openEntry().notes = t.value;
    save();
  } else if (t.id === 'ses-notes') {
    shownSession().notes = t.value;
    save();
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'ses-date') {
    if (t.value > todayISO()) toast("The date can't be in the future");
    else if (t.value) {
      shownSession().date = t.value;
      save();
    }
    render();
  } else if (t.id === 'ex-sort') {
    ui.sort = t.value;
    renderPickParts();
    $('#all-list').scrollTop = 0;
  } else if (t.id === 'import-file' && t.files[0]) {
    importData(t.files[0]);
    t.value = '';
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'muscle-new') $('[data-action="muscle-add"]').click();
  if (e.key === 'Enter' && e.target.dataset.set !== undefined) {
    const inputs = [...document.querySelectorAll('.sets input')];
    (inputs[inputs.indexOf(e.target) + 1] ?? $('.entry.open .next') ?? e.target).focus();
    e.preventDefault();
  }
  if (e.key === 'Escape' && ui.sheet) closeSheet();
});

// Keep "today" correct if the app stays open past midnight, without disturbing anything being typed.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !ui.sheet && !ui.draft && !document.activeElement?.matches('input, textarea')) render();
});

/* ---------- boot ---------- */
save(); // stores the defaults on first run, or the upgraded data
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
render();
