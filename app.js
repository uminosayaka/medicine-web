
/* MVP: medication manager (localStorage) */

const STORAGE_KEY = "medicine-web:mvp:v1";
const FONT_KEY = "medicine-web:font:v1";
const NOTIFY_KEY = "medicine-web:notify:v1";
const NOTIFIED_KEY = "medicine-web:notified:v1";
const OVERDUE_MINUTES = 30;

const WEEKDAYS = [
  { id: "mon", label: "月" },
  { id: "tue", label: "火" },
  { id: "wed", label: "水" },
  { id: "thu", label: "木" },
  { id: "fri", label: "金" },
  { id: "sat", label: "土" },
  { id: "sun", label: "日" },
];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function toDateKey(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseDateKey(s) {
  // s: YYYY-MM-DD
  const [y, m, d] = s.split("-").map((x) => Number(x));
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function nowIso() {
  const d = new Date();
  return `${toDateKey(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function toTimeHM(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function weekdayId(d) {
  const map = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  return map[d.getDay()];
}

function compareTime(a, b) {
  // HH:MM
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function uid() {
  // small unique id: time + random
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return { meds: [], intakes: [], memos: [] };
  }
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object") return { meds: [], intakes: [], memos: [] };
    if (!Array.isArray(v.meds)) v.meds = [];
    if (!Array.isArray(v.intakes)) v.intakes = [];
    if (!Array.isArray(v.memos)) v.memos = [];
    return v;
  } catch {
    return { meds: [], intakes: [], memos: [] };
  }
}

function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadFont() {
  const v = localStorage.getItem(FONT_KEY);
  return v || "M";
}

function saveFont(v) {
  localStorage.setItem(FONT_KEY, v);
}

function fontToPx(v) {
  if (v === "S") return 14;
  if (v === "M") return 16;
  if (v === "L") return 18;
  return 20; // XL
}

function fontToLabel(v) {
  if (v === "S") return "小";
  if (v === "M") return "中";
  if (v === "L") return "大";
  return "特大";
}

function esc(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function timeToMinutes(t) {
  // HH:MM -> minutes from 00:00
  const [h, m] = String(t).split(":").map((x) => Number(x));
  return h * 60 + m;
}

function loadNotifyEnabled() {
  return localStorage.getItem(NOTIFY_KEY) === "1";
}

function saveNotifyEnabled(v) {
  localStorage.setItem(NOTIFY_KEY, v ? "1" : "0");
}

function loadNotifiedSet() {
  const raw = localStorage.getItem(NOTIFIED_KEY);
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.map((x) => String(x)));
  } catch {
    return new Set();
  }
}

function saveNotifiedSet(set) {
  localStorage.setItem(NOTIFIED_KEY, JSON.stringify(Array.from(set)));
}

function showOverduePopup(items) {
  const dlg = el("overdueDialog");
  const list = el("odList");
  const text = el("odText");
  if (!dlg || !list || !text) return;
  if (dlg.open) return;

  text.textContent = `予定時刻から${OVERDUE_MINUTES}分以上経過しています`;
  list.innerHTML = "";

  for (const it of items) {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="card__top">
        <div>
          <div class="card__title">${esc(it.time)}　${esc(it.medName)}${it.doseText ? `・${esc(it.doseText)}` : ""}</div>
          <div class="card__sub">状態: <span class="badge badge--warn">${esc(it.status)}</span></div>
        </div>
      </div>
      <div class="actions">
        <button class="btn btn--primary" data-act="take">服用にする</button>
      </div>
    `;
    card.querySelector('[data-act="take"]').addEventListener("click", () => {
      setIntake(state, it.medId, it.dateKey, it.time, "服用");
      saveState(state);
      dlg.close();
      renderToday();
      if (views.calendar && !views.calendar.hidden) {
        renderCalendar();
      }
      runOverduePopupCheck();
    });
    list.appendChild(card);
  }

  dlg.showModal();
}

function notificationsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

async function ensureNotificationPermission() {
  if (!notificationsSupported()) return { ok: false, reason: "unsupported" };
  if (Notification.permission === "granted") return { ok: true };
  if (Notification.permission === "denied") return { ok: false, reason: "denied" };
  const p = await Notification.requestPermission();
  if (p === "granted") return { ok: true };
  return { ok: false, reason: p };
}

function updateNotifyButtonLabel() {
  const b = el("btnNotify");
  if (!b) return;
  if (!notificationsSupported()) {
    b.textContent = "通知（非対応）";
    b.disabled = true;
    return;
  }
  if (!loadNotifyEnabled()) {
    b.textContent = "通知を有効化";
    b.disabled = false;
    return;
  }
  b.textContent = "通知: 有効";
  b.disabled = false;
}

function intakeKey(medId, dateKey, time) {
  return `${medId}|${dateKey}|${time}`;
}

function getIntake(state, medId, dateKey, time) {
  const key = intakeKey(medId, dateKey, time);
  return state.intakes.find((x) => x.key === key) || null;
}

function setIntake(state, medId, dateKey, time, status) {
  const key = intakeKey(medId, dateKey, time);
  const existing = state.intakes.find((x) => x.key === key);
  if (existing) {
    existing.status = status;
    existing.recordedAt = nowIso();
    if (status === "服用") {
      existing.takenAt = nowIso();
    } else {
      existing.takenAt = null;
    }
    return;
  }
  state.intakes.push({
    id: uid(),
    key,
    medId,
    dateKey,
    time,
    status,
    recordedAt: nowIso(),
    takenAt: status === "服用" ? nowIso() : null,
  });
}

function deleteIntakesByMed(state, medId) {
  state.intakes = state.intakes.filter((x) => x.medId !== medId);
}

function getMemo(state, dateKey) {
  return state.memos.find((m) => m.dateKey === dateKey) || null;
}

function setMemo(state, dateKey, text) {
  const t = String(text || "").trim();
  const existing = state.memos.find((m) => m.dateKey === dateKey);
  if (existing) {
    existing.text = t;
    existing.updatedAt = nowIso();
    return;
  }
  state.memos.push({ id: uid(), dateKey, text: t, updatedAt: nowIso() });
}

function nextDoseForMed(state, med, fromDateKey) {
  // Find nearest scheduled slot >= fromDateKey among next 30 days.
  const base = parseDateKey(fromDateKey);
  for (let i = 0; i <= 30; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const dk = toDateKey(d);
    const slots = buildSlotsForDate([med], dk);
    if (slots.length > 0) {
      const first = slots.sort((a, b) => compareTime(a.time, b.time))[0];
      return `${first.dateKey} ${first.time}`;
    }
  }
  return "予定なし";
}

function medActiveOnDate(med, dateKey) {
  if (!med.active) return false;
  const d = parseDateKey(dateKey);
  const start = parseDateKey(med.schedule.startDate);
  if (d < start) return false;
  if (med.schedule.endDate) {
    const end = parseDateKey(med.schedule.endDate);
    if (d > end) return false;
  }
  const wd = weekdayId(d);
  const days = med.schedule.weekdays;
  if (!days || days.length === 0) return true;
  return days.includes(wd);
}

function buildSlotsForDate(meds, dateKey) {
  const slots = [];
  for (const med of meds) {
    if (!medActiveOnDate(med, dateKey)) continue;
    const times = med.schedule.times || [];
    for (const t of times) {
      slots.push({
        medId: med.id,
        medName: med.name,
        doseText: med.doseText || "",
        dateKey,
        time: t,
      });
    }
  }
  slots.sort((a, b) => {
    const c = compareTime(a.time, b.time);
    if (c !== 0) return c;
    return a.medName.localeCompare(b.medName, "ja");
  });
  return slots;
}

// --- UI ---

const el = (id) => document.getElementById(id);

const views = {
  today: el("viewToday"),
  calendar: el("viewCalendar"),
  meds: el("viewMeds"),
  medForm: el("viewMedForm"),
  font: el("viewFont"),
};

const state = loadState();

let medFormMode = "new"; // "new" | "edit"
let editingMedId = null;
let draftTimes = [];

let calMonth = null; // Date at first day of month
let calSelectedDateKey = null; // YYYY-MM-DD

function showView(name) {
  for (const [k, v] of Object.entries(views)) {
    v.hidden = k !== name;
  }
  if (name === "today") renderToday();
  if (name === "calendar") renderCalendar();
  if (name === "meds") renderMeds();
  if (name === "font") renderFont();
}

function monthStart(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

function monthLabel(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

function addMonths(d, delta) {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1, 0, 0, 0, 0);
}

function statusSummaryForDate(dateKey) {
  const slots = buildSlotsForDate(state.meds, dateKey);
  if (slots.length === 0) return { total: 0, done: 0, hasHold: false, hasUntaken: false };
  let done = 0;
  let hasHold = false;
  let hasUntaken = false;
  for (const s of slots) {
    const it = getIntake(state, s.medId, s.dateKey, s.time);
    const st = it ? it.status : "未服用";
    if (st === "服用") done++;
    if (st === "保留") hasHold = true;
    if (st !== "服用") hasUntaken = true;
  }
  return { total: slots.length, done, hasHold, hasUntaken };
}

function renderCalendar() {
  if (!calMonth) calMonth = monthStart(new Date());
  el("calMonthLabel").textContent = monthLabel(calMonth);

  const grid = el("calGrid");
  grid.innerHTML = "";

  const first = monthStart(calMonth);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());

  const todayKey = toDateKey(new Date());

  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const dk = toDateKey(d);
    const inMonth = d.getMonth() === calMonth.getMonth();

    const cell = document.createElement("div");
    cell.className = "cal__cell";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cal__btn";
    if (!inMonth) btn.classList.add("cal__btn--muted");
    if (dk === calSelectedDateKey) btn.classList.add("cal__btn--selected");
    btn.setAttribute("aria-label", `${dk} を選択`);

    const sum = statusSummaryForDate(dk);
    const dots = document.createElement("div");
    dots.className = "cal__dots";
    if (sum.total > 0) {
      const dot1 = document.createElement("span");
      dot1.className = "dot " + (sum.done === sum.total ? "dot--ok" : sum.hasHold ? "dot--warn" : "dot--muted");
      dots.appendChild(dot1);
    }
    if (dk === todayKey) {
      const dot2 = document.createElement("span");
      dot2.className = "dot dot--warn";
      dot2.title = "今日";
      dots.appendChild(dot2);
    }

    btn.innerHTML = `<div style="font-weight:900">${d.getDate()}</div>`;
    btn.appendChild(dots);

    btn.addEventListener("click", () => {
      calSelectedDateKey = dk;
      renderCalendar();
      renderCalendarDayDetail(dk);
    });

    cell.appendChild(btn);
    grid.appendChild(cell);
  }

  if (calSelectedDateKey) {
    renderCalendarDayDetail(calSelectedDateKey);
  } else {
    el("calDayLabel").textContent = "日付を選択してください";
    el("calDayKpi").textContent = "";
    el("calDayList").innerHTML = "";
    el("calDayEmpty").hidden = true;
    el("calMemo").value = "";
    el("calMemo").disabled = true;
  }
}

function renderCalendarDayDetail(dateKey) {
  el("calDayLabel").textContent = dateKey;

  const slots = buildSlotsForDate(state.meds, dateKey);
  const list = el("calDayList");
  list.innerHTML = "";

  el("calDayEmpty").hidden = slots.length !== 0;

  let done = 0;
  for (const s of slots) {
    const it = getIntake(state, s.medId, s.dateKey, s.time);
    const status = it ? it.status : "未服用";
    if (status === "服用") done++;

    const badgeClass =
      status === "服用" ? "badge badge--ok" : status === "保留" ? "badge badge--warn" : "badge badge--muted";

    const dose = s.doseText ? `・${esc(s.doseText)}` : "";
    let takenLine = "";
    if (it && it.status === "服用") {
      const t = it.takenAt ? toTimeHM(new Date(it.takenAt)) : null;
      takenLine = `<div class="card__sub">服用時刻: <span class="badge badge--ok">${esc(t || "未記録")}</span></div>`;
    }

    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="card__top">
        <div>
          <div class="card__title">${esc(s.time)}　${esc(s.medName)}${dose}</div>
          <div class="card__sub">状態: <span class="${badgeClass}">${esc(status)}</span></div>
          ${takenLine}
        </div>
      </div>
    `;
    list.appendChild(card);
  }

  el("calDayKpi").textContent = slots.length === 0 ? "" : `達成状況: ${done}/${slots.length}`;

  const memo = getMemo(state, dateKey);
  el("calMemo").disabled = false;
  el("calMemo").value = memo ? memo.text : "";
}

function setTitle(mode) {
  const h = el("hMedForm");
  const hint = el("medFormHint");
  if (mode === "edit") {
    h.textContent = "薬編集";
    hint.textContent = "編集して保存してください";
  } else {
    h.textContent = "薬登録";
    hint.textContent = "入力して保存してください";
  }
}

function clearErrors() {
  for (const id of ["eName", "eDose", "eNote", "eStart", "eEnd", "eWeek", "eTimes"]) {
    const e = el(id);
    e.hidden = true;
    e.textContent = "";
  }
}

function setError(id, msg) {
  const e = el(id);
  e.hidden = false;
  e.textContent = msg;
}

function renderWeekChecks() {
  const root = el("weekChecks");
  root.innerHTML = "";
  for (const w of WEEKDAYS) {
    const wrap = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = w.id;
    cb.id = `w-${w.id}`;
    const span = document.createElement("span");
    span.textContent = w.label;
    wrap.appendChild(cb);
    wrap.appendChild(span);
    root.appendChild(wrap);
  }
}

function getSelectedWeekdays() {
  const ids = [];
  for (const w of WEEKDAYS) {
    const cb = el(`w-${w.id}`);
    if (cb && cb.checked) ids.push(w.id);
  }
  return ids;
}

function setSelectedWeekdays(ids) {
  for (const w of WEEKDAYS) {
    const cb = el(`w-${w.id}`);
    if (cb) cb.checked = ids.includes(w.id);
  }
}

function renderTimeChips() {
  const root = el("timeChips");
  root.innerHTML = "";
  for (const t of draftTimes.slice().sort(compareTime)) {
    const chip = document.createElement("div");
    chip.className = "chip";
    chip.innerHTML = `<span>${esc(t)}</span>`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-label", `${t} を削除`);
    btn.textContent = "×";
    btn.addEventListener("click", () => {
      draftTimes = draftTimes.filter((x) => x !== t);
      renderTimeChips();
    });
    chip.appendChild(btn);
    root.appendChild(chip);
  }
}

function openMedFormNew() {
  medFormMode = "new";
  editingMedId = null;
  setTitle("new");
  clearErrors();
  el("fName").value = "";
  el("fDose").value = "";
  el("fNote").value = "";
  const today = toDateKey(new Date());
  el("fStart").value = today;
  el("fEnd").value = "";
  setSelectedWeekdays([]);
  draftTimes = [];
  renderTimeChips();
  el("dangerZone").hidden = true;
  showView("medForm");
}

function openMedFormEdit(medId) {
  const med = state.meds.find((m) => m.id === medId);
  if (!med) return;
  medFormMode = "edit";
  editingMedId = medId;
  setTitle("edit");
  clearErrors();
  el("fName").value = med.name;
  el("fDose").value = med.doseText || "";
  el("fNote").value = med.note || "";
  el("fStart").value = med.schedule.startDate;
  el("fEnd").value = med.schedule.endDate || "";
  setSelectedWeekdays(med.schedule.weekdays || []);
  draftTimes = (med.schedule.times || []).slice();
  renderTimeChips();
  el("dangerZone").hidden = false;
  showView("medForm");
}

function validateMedForm() {
  clearErrors();
  const name = el("fName").value.trim();
  const dose = el("fDose").value.trim();
  const note = el("fNote").value.trim();
  const start = el("fStart").value;
  const end = el("fEnd").value;
  const weekdays = getSelectedWeekdays();
  const times = draftTimes.slice().sort(compareTime);

  let ok = true;

  if (name.length === 0) {
    setError("eName", "薬名を入力してください");
    ok = false;
  } else if (name.length >= 31) {
    setError("eName", "薬名は30文字以内で入力してください");
    ok = false;
  }

  if (dose.length >= 31) {
    setError("eDose", "用量テキストは30文字以内で入力してください");
    ok = false;
  }
  if (note.length >= 101) {
    setError("eNote", "備考は100文字以内で入力してください");
    ok = false;
  }

  if (!start) {
    setError("eStart", "開始日を入力してください");
    ok = false;
  }
  if (start && end) {
    if (parseDateKey(end) < parseDateKey(start)) {
      setError("eEnd", "終了日は開始日以降を指定してください");
      ok = false;
    }
  }

  if (times.length === 0) {
    setError("eTimes", "服用時刻を1つ以上追加してください");
    ok = false;
  } else if (times.length >= 5) {
    setError("eTimes", "服用時刻は4つまで登録できます");
    ok = false;
  }
  const uniq = new Set(times);
  if (uniq.size !== times.length) {
    setError("eTimes", "同じ時刻は登録できません");
    ok = false;
  }

  return {
    ok,
    value: {
      name,
      dose,
      note,
      schedule: {
        startDate: start,
        endDate: end || null,
        weekdays,
        times,
      },
    },
  };
}

function saveMedFromForm() {
  const v = validateMedForm();
  if (!v.ok) return;

  if (medFormMode === "new") {
    state.meds.push({
      id: uid(),
      name: v.value.name,
      doseText: v.value.dose,
      note: v.value.note,
      active: true,
      schedule: v.value.schedule,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  } else {
    const med = state.meds.find((m) => m.id === editingMedId);
    if (!med) return;
    med.name = v.value.name;
    med.doseText = v.value.dose;
    med.note = v.value.note;
    med.schedule = v.value.schedule;
    med.updatedAt = nowIso();
  }
  saveState(state);
  showView("meds");
}

function renderToday() {
  const today = new Date();
  const dateKey = toDateKey(today);
  el("todayDate").textContent = dateKey;

  const slots = buildSlotsForDate(state.meds, dateKey);
  const list = el("todayList");
  list.innerHTML = "";

  if (slots.length === 0) {
    el("todayEmpty").hidden = false;
  } else {
    el("todayEmpty").hidden = true;
  }

  let done = 0;
  for (const s of slots) {
    const it = getIntake(state, s.medId, s.dateKey, s.time);
    const status = it ? it.status : "未服用";
    if (status === "服用") done++;

    const card = document.createElement("div");
    card.className = "card";

    const badgeClass =
      status === "服用" ? "badge badge--ok" : status === "保留" ? "badge badge--warn" : "badge badge--muted";

    const dose = s.doseText ? `・${esc(s.doseText)}` : "";
    let takenLine = "";
    if (it && it.status === "服用") {
      const t = it.takenAt ? toTimeHM(new Date(it.takenAt)) : null;
      takenLine = `<div class="card__sub">服用時刻: <span class="badge badge--ok">${esc(t || "未記録")}</span></div>`;
    }
    card.innerHTML = `
      <div class="card__top">
        <div>
          <div class="card__title">${esc(s.time)}　${esc(s.medName)}${dose}</div>
          <div class="card__sub">状態: <span class="${badgeClass}">${esc(status)}</span></div>
          ${takenLine}
        </div>
      </div>
      <div class="actions" aria-label="操作">
        <button class="btn btn--primary" data-act="take">服用</button>
        <button class="btn" data-act="undo">戻す</button>
        <button class="btn" data-act="hold">保留</button>
      </div>
    `;

    const btnTake = card.querySelector('[data-act="take"]');
    const btnUndo = card.querySelector('[data-act="undo"]');
    const btnHold = card.querySelector('[data-act="hold"]');

    btnUndo.disabled = status !== "服用";

    btnTake.addEventListener("click", () => {
      setIntake(state, s.medId, s.dateKey, s.time, "服用");
      saveState(state);
      renderToday();
    });
    btnUndo.addEventListener("click", () => {
      setIntake(state, s.medId, s.dateKey, s.time, "未服用");
      saveState(state);
      renderToday();
    });
    btnHold.addEventListener("click", () => {
      setIntake(state, s.medId, s.dateKey, s.time, "保留");
      saveState(state);
      renderToday();
    });

    list.appendChild(card);
  }

  el("todayKpi").textContent = `${done}/${slots.length}`;
  el("todayRemaining").textContent = String(slots.length - done);
}

function runOverdueNotificationCheck() {
  if (!loadNotifyEnabled()) return;
  if (!notificationsSupported()) return;
  if (Notification.permission !== "granted") return;

  const now = new Date();
  const dateKey = toDateKey(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const slots = buildSlotsForDate(state.meds, dateKey);
  if (slots.length === 0) return;

  const notified = loadNotifiedSet();
  let changed = false;

  for (const s of slots) {
    const it = getIntake(state, s.medId, s.dateKey, s.time);
    const status = it ? it.status : "未服用";
    if (status === "服用") continue;

    const dueMin = timeToMinutes(s.time);
    if (nowMin < dueMin + OVERDUE_MINUTES) continue;

    const onceKey = `${s.medId}|${dateKey}|${s.time}|overdue30`;
    if (notified.has(onceKey)) continue;

    const body = `予定: ${s.time}\n状態: ${status}`;
    new Notification(`服用予定から${OVERDUE_MINUTES}分以上経過: ${s.medName}`, { body });

    notified.add(onceKey);
    changed = true;
  }

  if (changed) saveNotifiedSet(notified);
}

function runOverduePopupCheck() {
  const now = new Date();
  const dateKey = toDateKey(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const slots = buildSlotsForDate(state.meds, dateKey);
  if (slots.length === 0) return;

  const notified = loadNotifiedSet();
  const overdueItems = [];
  let changed = false;

  for (const s of slots) {
    const it = getIntake(state, s.medId, s.dateKey, s.time);
    const status = it ? it.status : "未服用";
    if (status === "服用") continue;

    const dueMin = timeToMinutes(s.time);
    if (nowMin < dueMin + OVERDUE_MINUTES) continue;

    const onceKey = `${s.medId}|${dateKey}|${s.time}|popup30`;
    if (notified.has(onceKey)) continue;

    overdueItems.push({
      medId: s.medId,
      medName: s.medName,
      doseText: s.doseText || "",
      dateKey,
      time: s.time,
      status,
      onceKey,
    });
  }

  if (overdueItems.length > 0) {
    for (const x of overdueItems) {
      notified.add(x.onceKey);
      changed = true;
    }
    if (changed) saveNotifiedSet(notified);
    showOverduePopup(overdueItems);
  }
}

function renderMeds() {
  const list = el("medsList");
  list.innerHTML = "";

  const meds = state.meds.slice().sort((a, b) => a.name.localeCompare(b.name, "ja"));
  const todayKey = toDateKey(new Date());

  if (meds.length === 0) {
    el("medsEmpty").hidden = false;
  } else {
    el("medsEmpty").hidden = true;
  }

  for (const m of meds) {
    const next = nextDoseForMed(state, m, todayKey);
    const dose = m.doseText ? `・${esc(m.doseText)}` : "";
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="card__top">
        <div>
          <div class="card__title">${esc(m.name)}${dose}</div>
          <div class="card__sub">次の服用枠: ${esc(next)}</div>
        </div>
      </div>
      <div class="actions">
        <button class="btn btn--primary" data-act="edit">編集</button>
      </div>
    `;
    card.querySelector('[data-act="edit"]').addEventListener("click", () => openMedFormEdit(m.id));
    list.appendChild(card);
  }
}

function renderFont() {
  const v = loadFont();
  el("fontNow").textContent = fontToLabel(v);
  for (const [id, val] of [
    ["fontS", "S"],
    ["fontM", "M"],
    ["fontL", "L"],
    ["fontXL", "XL"],
  ]) {
    const b = el(id);
    b.classList.toggle("btn--primary", v === val);
  }
}

function applyFont() {
  const v = loadFont();
  const px = fontToPx(v);
  document.documentElement.style.setProperty("--fs", `${px}px`);
}

function setup() {
  renderWeekChecks();
  applyFont();
  updateNotifyButtonLabel();

  el("btnToday").addEventListener("click", () => showView("today"));
  el("btnCalendar").addEventListener("click", () => showView("calendar"));
  el("btnMeds").addEventListener("click", () => showView("meds"));
  el("btnFont").addEventListener("click", () => showView("font"));

  el("btnNotify").addEventListener("click", async () => {
    const r = await ensureNotificationPermission();
    if (!r.ok) {
      saveNotifyEnabled(false);
      updateNotifyButtonLabel();
      return;
    }
    saveNotifyEnabled(true);
    updateNotifyButtonLabel();
    runOverdueNotificationCheck();
  });

  el("btnPrevMonth").addEventListener("click", () => {
    calMonth = addMonths(calMonth || monthStart(new Date()), -1);
    renderCalendar();
  });
  el("btnNextMonth").addEventListener("click", () => {
    calMonth = addMonths(calMonth || monthStart(new Date()), 1);
    renderCalendar();
  });
  el("calMemo").addEventListener("input", () => {
    if (!calSelectedDateKey) return;
    setMemo(state, calSelectedDateKey, el("calMemo").value);
    saveState(state);
  });

  el("btnAddMed").addEventListener("click", openMedFormNew);
  el("btnCancelMed").addEventListener("click", () => showView("meds"));
  el("btnSaveMed").addEventListener("click", saveMedFromForm);

  el("btnAddTime").addEventListener("click", () => {
    clearErrors();
    const t = el("fTime").value;
    if (!t) return;
    if (draftTimes.length >= 4) {
      setError("eTimes", "服用時刻は4つまで登録できます");
      return;
    }
    if (draftTimes.includes(t)) {
      setError("eTimes", "同じ時刻は登録できません");
      return;
    }
    draftTimes.push(t);
    el("fTime").value = "";
    renderTimeChips();
  });

  const dlg = el("confirmDialog");
  let pendingDeleteId = null;
  el("btnDeleteMed").addEventListener("click", () => {
    pendingDeleteId = editingMedId;
    dlg.showModal();
  });
  dlg.addEventListener("close", () => {
    if (dlg.returnValue !== "ok") return;
    const id = pendingDeleteId;
    pendingDeleteId = null;
    if (!id) return;
    state.meds = state.meds.filter((m) => m.id !== id);
    deleteIntakesByMed(state, id);
    saveState(state);
    showView("meds");
  });

  el("btnCloseFont").addEventListener("click", () => showView("today"));
  el("fontS").addEventListener("click", () => {
    saveFont("S"); applyFont(); renderFont();
  });
  el("fontM").addEventListener("click", () => {
    saveFont("M"); applyFont(); renderFont();
  });
  el("fontL").addEventListener("click", () => {
    saveFont("L"); applyFont(); renderFont();
  });
  el("fontXL").addEventListener("click", () => {
    saveFont("XL"); applyFont(); renderFont();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      runOverduePopupCheck();
      runOverdueNotificationCheck();
    }
  });
  window.addEventListener("focus", () => {
    runOverduePopupCheck();
    runOverdueNotificationCheck();
  });
  setInterval(() => {
    runOverduePopupCheck();
    runOverdueNotificationCheck();
  }, 60 * 1000);

  showView("today");
  runOverduePopupCheck();
  runOverdueNotificationCheck();
}

setup();
