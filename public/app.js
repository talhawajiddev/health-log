// ─── API ────────────────────────────────────────────────────
const API = "/api";
let token = localStorage.getItem("hl_token");
let currentUser = null;
let saveTimer = null;

async function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json", ...opts.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + path, { ...opts, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || "Request failed");
  return body;
}

// ─── CONFIG (from user profile) ─────────────────────────────
let START = new Date("2026-06-15");
let WEEKS = 12;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
let T = { cal: 2378, prot: 175, steps: 5000, sleep: 7 };

function applyUserProfile(user) {
  currentUser = user;
  START = new Date(user.startDate + "T00:00:00");
  WEEKS = user.programWeeks || 12;
  T = { ...user.targets };
  document.getElementById("user-name").textContent = user.name || user.email;
  const name = (user.name || "MY").toUpperCase().split(" ")[0];
  document.getElementById("user-logo").innerHTML = `${name}<br><span>LOGBOOK</span>`;
  document.getElementById("program-eyebrow").textContent =
    `${WEEKS}-Week Accountability Log · Started ${fmtDateLong(START)}`;
  document.getElementById("targets").innerHTML = [
    ["Calories", `${T.cal.toLocaleString()} kcal`],
    ["Protein", `${T.prot}g`],
    ["Steps", T.steps.toLocaleString()],
    ["Sleep", `${T.sleep}+ hrs`],
    ["Workouts / week", "5"],
  ].map(([l, v]) => `<div class="target-chip"><span class="tl">${l}</span><span class="tv">${v}</span></div>`).join("");
}

// ─── DATA ───────────────────────────────────────────────────
function blankDay() {
  return { cal: "", prot: "", steps: "", workout: false, wtype: "", sleep: "", wake: "", note: "" };
}
function blankWeek() {
  return { weight: "", days: Array.from({ length: 7 }, blankDay) };
}

let data = [];

function scheduleSave() {
  document.getElementById("sync-status").textContent = "Saving...";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveToCloud, 800);
}

async function saveToCloud() {
  if (!token) return;
  try {
    await api("/logbook", { method: "PUT", body: JSON.stringify({ data }) });
    document.getElementById("sync-status").textContent = "Synced";
  } catch (e) {
    document.getElementById("sync-status").textContent = "Sync failed";
  }
}

async function saveAll() {
  await saveToCloud();
  const msg = document.getElementById("save-msg");
  msg.classList.add("show");
  setTimeout(() => msg.classList.remove("show"), 2000);
}

// ─── HELPERS ────────────────────────────────────────────────
function getDate(wi, di) {
  const d = new Date(START);
  d.setDate(d.getDate() + wi * 7 + di);
  return d;
}

function fmtDate(d) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function fmtDateLong(d) {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function toISODate(d) {
  return d.toISOString().slice(0, 10);
}

function sleepHours(s, w) {
  if (!s || !w) return null;
  const [sh, sm] = s.split(":").map(Number);
  const [wh, wm] = w.split(":").map(Number);
  let mins = wh * 60 + wm - (sh * 60 + sm);
  if (mins < 0) mins += 1440;
  return (mins / 60).toFixed(1);
}

function calOk(d) { return d.cal !== "" && Number(d.cal) <= T.cal * 1.05; }
function protOk(d) { return d.prot !== "" && Number(d.prot) >= T.prot * 0.95; }
function stepsOk(d) { return d.steps !== "" && Number(d.steps) >= T.steps; }
function sleepOk(d) { const h = sleepHours(d.sleep, d.wake); return h !== null && Number(h) >= T.sleep; }
function isLogged(d) { return d.cal !== "" || d.prot !== "" || d.steps !== ""; }

// ─── LOGBOOK UI ─────────────────────────────────────────────
function updateOverall() {
  const all = data.flatMap((w) => w.days);
  const logged = all.filter(isLogged).length;
  const workouts = all.filter((d) => d.workout).length;
  const calDays = all.filter(calOk).length;
  const protDays = all.filter(protOk).length;
  const weights = data.map((w) => w.weight).filter(Boolean).map(Number);
  const latest = weights.length ? weights[weights.length - 1] : null;
  const startWt = currentUser?.startWeight;

  document.getElementById("ov-logged").textContent = `${logged}/${WEEKS * 7}`;
  document.getElementById("ov-workouts").textContent = workouts;
  document.getElementById("ov-cal").textContent = logged ? `${Math.round((calDays / logged) * 100)}%` : "—";
  document.getElementById("ov-prot").textContent = logged ? `${Math.round((protDays / logged) * 100)}%` : "—";
  document.getElementById("ov-wt").textContent = latest ? `${latest} lbs` : "—";
  document.getElementById("ov-lost").textContent =
    latest && startWt ? `${(startWt - latest).toFixed(1)} lbs` : "—";
}

function updateWeekSummary(wi) {
  const w = data[wi];
  const logged = w.days.filter(isLogged).length;
  const workouts = w.days.filter((d) => d.workout).length;
  const calDays = w.days.filter(calOk).length;
  const protDays = w.days.filter(protOk).length;
  const stepDays = w.days.filter(stepsOk).length;
  const calArr = w.days.filter((d) => d.cal !== "").map((d) => Number(d.cal));
  const protArr = w.days.filter((d) => d.prot !== "").map((d) => Number(d.prot));
  const avgCal = calArr.length ? Math.round(calArr.reduce((a, b) => a + b, 0) / calArr.length) : null;
  const avgProt = protArr.length ? Math.round(protArr.reduce((a, b) => a + b, 0) / protArr.length) : null;

  const el = document.getElementById(`ws-${wi}`);
  if (!el) return;
  if (!logged) {
    el.innerHTML = '<p style="color:#3a3c42;font-family:\'DM Mono\',monospace;font-size:11px;padding:10px 0;">No data logged this week.</p>';
    return;
  }
  el.innerHTML = `
    <div class="week-summary">${[
      ["Days Logged", `${logged}/7`],
      ["Workouts", `${workouts}/7`],
      ["Cal On Target", `${calDays}/${logged} days`],
      ["Protein On Target", `${protDays}/${logged} days`],
      ["Steps On Target", `${stepDays}/${logged} days`],
      ["Avg Calories", avgCal ? `${avgCal} kcal` : "—"],
      ["Avg Protein", avgProt ? `${avgProt}g` : "—"],
      ["Week Weight", w.weight ? `${w.weight} lbs` : "—"],
    ].map(([l, v]) => `<div class="ws-cell"><div class="wsl">${l}</div><div class="wsv">${v}</div></div>`).join("")}</div>`;
}

function pillsHTML(d) {
  const filled = isLogged(d);
  if (!filled && !d.workout) return '<span style="color:#3a3c42;font-size:12px;">—</span>';
  return [
    { k: "C", ok: calOk(d), f: d.cal !== "" },
    { k: "P", ok: protOk(d), f: d.prot !== "" },
    { k: "S", ok: stepsOk(d), f: d.steps !== "" },
    { k: "Z", ok: sleepOk(d), f: d.sleep !== "" },
    { k: "W", ok: d.workout, f: true },
  ].map((p) => `<span class="pill ${!p.f ? "" : p.ok ? "ok" : "fail"}">${p.k}</span>`).join("");
}

function summaryText(d) {
  const parts = [];
  if (d.cal) parts.push(`<span class="${calOk(d) ? "ok" : "fail"}">${Number(d.cal).toLocaleString()} kcal</span>`);
  if (d.prot) parts.push(`<span class="${protOk(d) ? "ok" : "fail"}">${d.prot}g prot</span>`);
  if (d.steps) parts.push(`${Number(d.steps).toLocaleString()} steps`);
  const h = sleepHours(d.sleep, d.wake);
  if (h) parts.push(`${h}h sleep`);
  return parts.join(" · ");
}

function updateDayRow(wi, di) {
  const d = data[wi].days[di];
  const el = document.getElementById(`dh-${wi}-${di}`);
  if (!el) return;
  el.querySelector(".day-pills").innerHTML = pillsHTML(d);
  el.querySelector(".day-summary").innerHTML = summaryText(d);
  updateWeekDots(wi);
  updateWeekSummary(wi);
  updateOverall();
}

function updateWeekDots(wi) {
  const el = document.getElementById(`wdots-${wi}`);
  if (!el) return;
  el.innerHTML = data[wi].days.map((d) => pillsHTML(d)).join('<span style="width:6px;display:inline-block;"></span>');
}

function updateWeekWeightDisplay(wi) {
  const el = document.getElementById(`wwt-${wi}`);
  if (!el) return;
  const w = data[wi].weight;
  el.textContent = w ? `${w} lbs` : "no weight";
  el.className = "week-wt" + (w ? " filled" : "");
}

function onField(wi, di, field, val, feedbackId, checkFn) {
  data[wi].days[di][field] = val;
  scheduleSave();
  updateDayRow(wi, di);
  if (feedbackId) {
    const fb = document.getElementById(feedbackId);
    if (!fb) return;
    if (val === "") { fb.textContent = ""; fb.className = "feedback"; return; }
    const ok = checkFn(data[wi].days[di]);
    fb.className = "feedback " + (ok ? "ok" : "fail");
    if (field === "cal") {
      fb.textContent = ok ? "✓ On target" : `${Number(val) - T.cal > 0 ? "+" : ""}${Number(val) - T.cal} kcal`;
    } else if (field === "prot") {
      fb.textContent = ok ? "✓ On target" : `${Number(val) - T.prot}g from target`;
    } else if (field === "steps") {
      fb.textContent = ok ? "✓ On target" : `${(T.steps - Number(val)).toLocaleString()} short`;
    }
  }
}

function onSleep(wi, di, field, val) {
  data[wi].days[di][field] = val;
  scheduleSave();
  const s = data[wi].days[di].sleep;
  const w = data[wi].days[di].wake;
  const h = sleepHours(s, w);
  const fb = document.getElementById(`sfb-${wi}-${di}`);
  if (fb) {
    if (!h) { fb.textContent = ""; }
    else {
      const ok = Number(h) >= T.sleep;
      fb.className = "feedback " + (ok ? "ok" : "fail");
      fb.textContent = `${h}h sleep ${ok ? "✓" : `(${(T.sleep - Number(h)).toFixed(1)}h short)`}`;
    }
  }
  updateDayRow(wi, di);
}

function onWorkout(wi, di, checked) {
  data[wi].days[di].workout = checked;
  scheduleSave();
  const label = document.getElementById(`wlabel-${wi}-${di}`);
  if (label) { label.textContent = checked ? "✓ Lifted" : "Rest day"; label.className = checked ? "checked" : ""; }
  const wtype = document.getElementById(`wtype-${wi}-${di}`);
  if (wtype) wtype.style.display = checked ? "block" : "none";
  updateDayRow(wi, di);
}

function onWeekWeight(wi, val) {
  data[wi].weight = val;
  scheduleSave();
  updateWeekWeightDisplay(wi);
  updateWeekSummary(wi);
  updateOverall();
}

function toggleWeek(wi) {
  const body = document.getElementById(`wb-${wi}`);
  const arrow = document.getElementById(`wa-${wi}`);
  const open = body.classList.toggle("open");
  arrow.textContent = open ? "▲" : "▼";
}

function toggleDay(wi, di) {
  const form = document.getElementById(`df-${wi}-${di}`);
  const arrow = document.getElementById(`da-${wi}-${di}`);
  const open = form.classList.toggle("open");
  arrow.textContent = open ? "▲" : "▼";
}

function renderLogbook() {
  const main = document.getElementById("main");
  let html = "";
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (let wi = 0; wi < WEEKS; wi++) {
    const w = data[wi];
    const weekStart = getDate(wi, 0);
    const weekEnd = getDate(wi, 6);
    weekStart.setHours(0, 0, 0, 0);
    weekEnd.setHours(23, 59, 59, 999);
    const isCurrent = today >= weekStart && today <= weekEnd;
    const dateRange = `${fmtDate(getDate(wi, 0))} – ${fmtDate(getDate(wi, 6))}`;

    html += `
    <div class="week">
      <div class="week-header" onclick="toggleWeek(${wi})">
        <div class="week-label ${isCurrent ? "current" : ""}">Week ${wi + 1}</div>
        <div style="flex:1;min-width:0;">
          <div class="week-dates">${dateRange}${isCurrent ? ' <span style="font-family:\'DM Mono\',monospace;font-size:9px;letter-spacing:.1em;background:#1a2600;color:#c8f56a;padding:2px 6px;margin-left:6px;">NOW</span>' : ""}</div>
          <div class="week-dots" id="wdots-${wi}" style="margin-top:5px;display:flex;gap:5px;flex-wrap:wrap;"></div>
        </div>
        <div class="week-wt" id="wwt-${wi}">${w.weight ? `${w.weight} lbs` : "no weight"}</div>
        <div class="week-arrow" id="wa-${wi}">${isCurrent ? "▲" : "▼"}</div>
      </div>
      <div class="week-body ${isCurrent ? "open" : ""}" id="wb-${wi}">
        <div class="week-weight-row">
          <span class="wwr-label">Mon AM Weigh-in (lbs)</span>
          <input type="number" step="0.1" placeholder="e.g. 238.5" style="width:130px;background:#1c1d20;border:1px solid #2a2b2f;color:#e8e9eb;font-family:'DM Mono',monospace;font-size:12px;padding:6px 10px;outline:none;"
            value="${w.weight}" oninput="onWeekWeight(${wi}, this.value)" />
        </div>
        ${DAYS.map((dayName, di) => {
          const d = w.days[di];
          const h = sleepHours(d.sleep, d.wake);
          return `
          <div class="day">
            <div class="day-header" id="dh-${wi}-${di}" onclick="toggleDay(${wi},${di})">
              <div><div class="day-name">${dayName}</div><div class="day-date">${fmtDate(getDate(wi, di))}</div></div>
              <div class="day-pills">${pillsHTML(d)}</div>
              <div class="day-summary">${summaryText(d)}</div>
              <div class="day-arrow" id="da-${wi}-${di}">▼</div>
            </div>
            <div class="day-form" id="df-${wi}-${di}">
              <div class="form-grid">
                <div class="field">
                  <label>Calories <span>target ${T.cal.toLocaleString()}</span></label>
                  <input type="number" placeholder="e.g. 2350" value="${d.cal}" oninput="onField(${wi},${di},'cal',this.value,'cfb-${wi}-${di}',calOk)" />
                  <div class="feedback ${d.cal ? (calOk(d) ? "ok" : "fail") : ""}" id="cfb-${wi}-${di}">${d.cal ? (calOk(d) ? "✓ On target" : `${Number(d.cal) - T.cal > 0 ? "+" : ""}${Number(d.cal) - T.cal} kcal`) : ""}</div>
                </div>
                <div class="field">
                  <label>Protein (g) <span>target ${T.prot}g</span></label>
                  <input type="number" placeholder="e.g. 175" value="${d.prot}" oninput="onField(${wi},${di},'prot',this.value,'pfb-${wi}-${di}',protOk)" />
                  <div class="feedback ${d.prot ? (protOk(d) ? "ok" : "fail") : ""}" id="pfb-${wi}-${di}">${d.prot ? (protOk(d) ? "✓ On target" : `${Number(d.prot) - T.prot}g from target`) : ""}</div>
                </div>
                <div class="field">
                  <label>Steps <span>target ${T.steps.toLocaleString()}</span></label>
                  <input type="number" placeholder="e.g. 5200" value="${d.steps}" oninput="onField(${wi},${di},'steps',this.value,'stfb-${wi}-${di}',stepsOk)" />
                  <div class="feedback ${d.steps ? (stepsOk(d) ? "ok" : "fail") : ""}" id="stfb-${wi}-${di}">${d.steps ? (stepsOk(d) ? "✓ On target" : `${(T.steps - Number(d.steps)).toLocaleString()} short`) : ""}</div>
                </div>
                <div class="field">
                  <label>Sleep Time</label>
                  <input type="time" value="${d.sleep}" onchange="onSleep(${wi},${di},'sleep',this.value)" />
                </div>
                <div class="field">
                  <label>Wake Time</label>
                  <input type="time" value="${d.wake}" onchange="onSleep(${wi},${di},'wake',this.value)" />
                  <div class="feedback ${h ? (sleepOk(d) ? "ok" : "fail") : ""}" id="sfb-${wi}-${di}">${h ? `${h}h sleep ${sleepOk(d) ? "✓" : `(${(T.sleep - Number(h)).toFixed(1)}h short)`}` : ""}</div>
                </div>
                <div class="field">
                  <label>Workout</label>
                  <div class="checkbox-row">
                    <input type="checkbox" ${d.workout ? "checked" : ""} onchange="onWorkout(${wi},${di},this.checked)" />
                    <span id="wlabel-${wi}-${di}" class="${d.workout ? "checked" : ""}">${d.workout ? "✓ Lifted" : "Rest day"}</span>
                  </div>
                  <div id="wtype-${wi}-${di}" style="margin-top:8px;display:${d.workout ? "block" : "none"};">
                    <input type="text" placeholder="Push / Pull / Legs" value="${d.wtype}" oninput="data[${wi}].days[${di}].wtype=this.value;scheduleSave();" />
                  </div>
                </div>
              </div>
              <div class="field">
                <label>Note / How You Felt</label>
                <textarea placeholder="Energy, hunger, mood..." oninput="data[${wi}].days[${di}].note=this.value;scheduleSave();">${d.note}</textarea>
              </div>
            </div>
          </div>`;
        }).join("")}
        <div id="ws-${wi}" style="margin-top:14px;"></div>
      </div>
    </div>`;
  }

  main.innerHTML = html;
  for (let wi = 0; wi < WEEKS; wi++) {
    updateWeekDots(wi);
    updateWeekSummary(wi);
    updateWeekWeightDisplay(wi);
  }
  updateOverall();
}

// Expose handlers for inline onclick
window.toggleWeek = toggleWeek;
window.toggleDay = toggleDay;
window.onField = onField;
window.onSleep = onSleep;
window.onWorkout = onWorkout;
window.onWeekWeight = onWeekWeight;
window.scheduleSave = scheduleSave;
window.data = data;

// ─── CALORIE LOG ────────────────────────────────────────────
let calSelectedDate = new Date();
calSelectedDate.setHours(0, 0, 0, 0);
let dayMeals = [];

const MEAL_LABELS = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snacks" };

function setCalDate(d) {
  calSelectedDate = new Date(d);
  calSelectedDate.setHours(0, 0, 0, 0);
  loadMeals();
}

async function loadMeals() {
  const dateStr = toISODate(calSelectedDate);
  document.getElementById("cal-date-label").textContent = fmtDateLong(calSelectedDate);
  try {
    const { meals, totals } = await api(`/meals?date=${dateStr}`);
    dayMeals = meals;
    renderMeals(totals);
  } catch {
    dayMeals = [];
    renderMeals({ calories: 0, protein: 0, carbs: 0, fat: 0 });
  }
}

function renderMeals(totals) {
  const calDelta = totals.calories - T.cal;
  const protDelta = totals.protein - T.prot;
  document.getElementById("cal-totals").innerHTML = [
    ["Total Calories", totals.calories, calDelta <= 0 ? "under" : "over", `${calDelta > 0 ? "+" : ""}${calDelta} vs target`],
    ["Protein", `${Math.round(totals.protein)}g`, protDelta >= 0 ? "under" : "over", `${protDelta >= 0 ? "+" : ""}${Math.round(protDelta)}g vs target`],
    ["Carbs", `${Math.round(totals.carbs)}g`, "", ""],
    ["Fat", `${Math.round(totals.fat)}g`, "", ""],
    ["Meals Logged", dayMeals.length, "", ""],
  ].map(([l, v, cls, sub]) => `
    <div class="cal-total-cell">
      <div class="ctl">${l}</div>
      <div class="ctv ${cls}">${v}</div>
      ${sub ? `<div style="font-family:'DM Mono',monospace;font-size:10px;color:var(--muted);margin-top:4px;">${sub}</div>` : ""}
    </div>`).join("");

  const sections = document.getElementById("meal-sections");
  sections.innerHTML = Object.keys(MEAL_LABELS).map((type) => {
    const items = dayMeals.filter((m) => m.mealType === type);
    const typeCals = items.reduce((a, m) => a + m.calories, 0);
    return `
    <div class="meal-section">
      <div class="meal-section-header">
        <h3>${MEAL_LABELS[type]}</h3>
        <span class="meal-section-total">${typeCals} kcal · ${items.length} item${items.length !== 1 ? "s" : ""}</span>
      </div>
      <div class="meal-list">
        ${items.length ? items.map((m) => `
          <div class="meal-item">
            <div>
              <div class="meal-item-name">${escapeHtml(m.foodName)}</div>
              <div class="meal-item-meta">${m.serving || ""}${m.protein ? ` · ${m.protein}g protein` : ""}${m.carbs ? ` · ${m.carbs}g carbs` : ""}${m.fat ? ` · ${m.fat}g fat` : ""}</div>
            </div>
            <div class="meal-item-cals">${m.calories} kcal</div>
            <button class="meal-item-del" onclick="deleteMeal(${m.id})" title="Remove">×</button>
          </div>`).join("") : `<div class="meal-empty">No items logged</div>`}
      </div>
    </div>`;
  }).join("");
}

async function deleteMeal(id) {
  try {
    const result = await api(`/meals/${id}`, { method: "DELETE" });
    if (result.dayTotal && result.dayTotal.weekIndex >= 0) {
      const { weekIndex: wi, dayIndex: di } = result.dayTotal;
      if (data[wi]?.days[di]) {
        data[wi].days[di].cal = result.dayTotal.calories ? String(result.dayTotal.calories) : "";
        data[wi].days[di].prot = result.dayTotal.protein ? String(result.dayTotal.protein) : "";
        updateDayRow(wi, di);
      }
    }
    await loadMeals();
  } catch (e) {
    alert(e.message);
  }
}
window.deleteMeal = deleteMeal;

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ─── ANALYTICS ──────────────────────────────────────────────
async function loadAnalytics() {
  const el = document.getElementById("analytics-content");
  el.innerHTML = '<p style="color:var(--muted);font-family:\'DM Mono\',monospace;font-size:11px;">Loading analytics...</p>';
  try {
    const a = await api("/analytics");
    el.innerHTML = renderAnalytics(a);
  } catch (e) {
    el.innerHTML = `<p style="color:var(--red);">${e.message}</p>`;
  }
}

function renderBarChart(items, valueKey, maxVal, labelFn, okFn) {
  if (!items.length) return '<p style="color:var(--dim);font-size:11px;">No data yet</p>';
  const max = maxVal || Math.max(...items.map((i) => i[valueKey]), 1);
  return `<div class="bar-chart">${items.slice(-14).map((item) => {
    const pct = Math.round((item[valueKey] / max) * 100);
    const ok = okFn ? okFn(item) : true;
    return `<div class="bar-col">
      <div class="bar-fill ${ok ? "" : "fail"}" style="height:${pct}%"></div>
      <div class="bar-label">${labelFn(item)}</div>
    </div>`;
  }).join("")}</div>`;
}

function renderLineChart(points, valueKey, target) {
  if (points.length < 2) return '<p style="color:var(--dim);font-size:11px;">Need more data points</p>';
  const vals = points.map((p) => p[valueKey]);
  const min = Math.min(...vals, target || 0) * 0.95;
  const max = Math.max(...vals, target || 0) * 1.05;
  const range = max - min || 1;
  const w = 100;
  const h = 100;
  const step = w / (points.length - 1);
  const coords = points.map((p, i) => {
    const x = i * step;
    const y = h - ((p[valueKey] - min) / range) * h;
    return `${x},${y}`;
  }).join(" ");
  const targetY = target != null ? h - ((target - min) / range) * h : null;
  return `<div class="line-chart"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    ${targetY != null ? `<line x1="0" y1="${targetY}" x2="${w}" y2="${targetY}" stroke="#3a3c42" stroke-width="0.5" stroke-dasharray="2,2"/>` : ""}
    <polyline fill="none" stroke="#c8f56a" stroke-width="1.5" points="${coords}"/>
  </svg></div>`;
}

function renderAnalytics(a) {
  const o = a.overview;
  const macroMax = Math.max(a.macroBreakdown.protein, a.macroBreakdown.carbs, a.macroBreakdown.fat, 1);

  return `
  <div class="analytics-grid">
    <div class="chart-card">
      <h3>Logging Streak</h3>
      <div class="big-stat">${o.loggingStreak}</div>
      <div class="big-stat-sub">days · best ${o.bestLoggingStreak}</div>
    </div>
    <div class="chart-card">
      <h3>Calorie Adherence</h3>
      <div class="big-stat">${o.calOnTrackPct != null ? `${o.calOnTrackPct}%` : "—"}</div>
      <div class="big-stat-sub">${o.bestCalorieStreak} day best streak on target</div>
    </div>
    <div class="chart-card">
      <h3>Avg Daily Calories</h3>
      <div class="big-stat">${o.avgCalories ?? "—"}</div>
      <div class="big-stat-sub">target ${a.targets.cal} kcal</div>
    </div>
    <div class="chart-card">
      <h3>Weight Lost</h3>
      <div class="big-stat">${o.weightLost != null ? `${o.weightLost}` : "—"}</div>
      <div class="big-stat-sub">${o.weightLost != null ? "lbs from start" : "log weigh-ins to track"}</div>
    </div>

    <div class="chart-card wide">
      <h3>Calorie Trend (last 14 days)</h3>
      ${renderBarChart(a.calorieTrend, "calories", a.targets.cal * 1.2, (i) => i.date.slice(5), (i) => i.onTarget)}
    </div>

    <div class="chart-card wide">
      <h3>Weight Trend</h3>
      ${renderLineChart(a.weightTrend.map((w) => ({ weight: w.weight })), "weight", o.startWeight)}
    </div>

    <div class="chart-card">
      <h3>Protein Adherence</h3>
      <div class="big-stat">${o.protOnTrackPct != null ? `${o.protOnTrackPct}%` : "—"}</div>
      <div class="big-stat-sub">avg ${o.avgProtein ?? "—"}g / day</div>
    </div>
    <div class="chart-card">
      <h3>Steps On Track</h3>
      <div class="big-stat">${o.stepsOnTrackPct != null ? `${o.stepsOnTrackPct}%` : "—"}</div>
      <div class="big-stat-sub">target ${a.targets.steps.toLocaleString()}</div>
    </div>
    <div class="chart-card">
      <h3>Sleep On Track</h3>
      <div class="big-stat">${o.sleepOnTrackPct != null ? `${o.sleepOnTrackPct}%` : "—"}</div>
      <div class="big-stat-sub">target ${a.targets.sleep}+ hrs</div>
    </div>
    <div class="chart-card">
      <h3>Total Workouts</h3>
      <div class="big-stat">${o.workouts}</div>
      <div class="big-stat-sub">${o.totalMealsLogged} meals logged</div>
    </div>

    <div class="chart-card wide">
      <h3>Macro Breakdown (last 30 days from meal log)</h3>
      <div class="macro-bars">
        ${[["Protein", a.macroBreakdown.protein], ["Carbs", a.macroBreakdown.carbs], ["Fat", a.macroBreakdown.fat]].map(([l, v]) => `
          <div class="macro-row">
            <div class="ml">${l}</div>
            <div class="mb"><div class="mb-fill" style="width:${Math.round((v / macroMax) * 100)}%"></div></div>
            <div class="mv">${Math.round(v)}g</div>
          </div>`).join("")}
      </div>
      <div style="margin-top:10px;font-family:'DM Mono',monospace;font-size:11px;color:var(--muted);">${a.macroBreakdown.calories.toLocaleString()} kcal from meals</div>
    </div>

    <div class="chart-card wide">
      <h3>Calories by Meal Type (last 30 days)</h3>
      ${renderBarChart(
        Object.entries(a.mealCalorieByType).map(([k, v]) => ({ type: k, calories: v })),
        "calories",
        Math.max(...Object.values(a.mealCalorieByType), 1),
        (i) => MEAL_LABELS[i.type] || i.type,
        () => true
      )}
    </div>

    <div class="chart-card wide">
      <h3>Weekly Report</h3>
      ${a.weeklyStats.length ? `
      <table class="report-table">
        <thead><tr>
          <th>Week</th><th>Logged</th><th>Workouts</th><th>Cal OK</th><th>Prot OK</th><th>Avg Cal</th><th>Avg Prot</th><th>Weight</th>
        </tr></thead>
        <tbody>${a.weeklyStats.map((w) => `
          <tr>
            <td>${w.week}</td>
            <td>${w.daysLogged}/7</td>
            <td>${w.workouts}</td>
            <td class="${w.calOnTarget >= w.daysLogged * 0.7 ? "ok" : "fail"}">${w.calOnTarget}/${w.daysLogged}</td>
            <td class="${w.protOnTarget >= w.daysLogged * 0.7 ? "ok" : "fail"}">${w.protOnTarget}/${w.daysLogged}</td>
            <td>${w.avgCalories ?? "—"}</td>
            <td>${w.avgProtein ?? "—"}g</td>
            <td>${w.weight ?? "—"}</td>
          </tr>`).join("")}
        </tbody>
      </table>` : '<p style="color:var(--dim);font-size:11px;">No weekly data yet</p>'}
    </div>
  </div>`;
}

// ─── AUTH UI ────────────────────────────────────────────────
function showAuth() {
  document.getElementById("auth-screen").classList.remove("hidden");
  document.getElementById("app").style.display = "none";
}

function showApp() {
  document.getElementById("auth-screen").classList.add("hidden");
  document.getElementById("app").style.display = "block";
}

function showAuthError(msg) {
  const el = document.getElementById("auth-error");
  el.textContent = msg;
  el.classList.toggle("hidden", !msg);
}

document.querySelectorAll(".auth-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".auth-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    const isLogin = tab.dataset.tab === "login";
    document.getElementById("login-form").classList.toggle("hidden", !isLogin);
    document.getElementById("register-form").classList.toggle("hidden", isLogin);
    showAuthError("");
  });
});

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthError("");
  const fd = new FormData(e.target);
  try {
    const res = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }),
    });
    token = res.token;
    localStorage.setItem("hl_token", token);
    await initApp(res.user);
  } catch (err) {
    showAuthError(err.message);
  }
});

document.getElementById("register-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthError("");
  const fd = new FormData(e.target);
  try {
    const res = await api("/auth/register", {
      method: "POST",
      body: JSON.stringify({
        email: fd.get("email"),
        password: fd.get("password"),
        name: fd.get("name"),
        startWeight: fd.get("startWeight") ? Number(fd.get("startWeight")) : null,
        startDate: fd.get("startDate"),
      }),
    });
    token = res.token;
    localStorage.setItem("hl_token", token);
    await initApp(res.user);
  } catch (err) {
    showAuthError(err.message);
  }
});

document.getElementById("logout-btn").addEventListener("click", () => {
  token = null;
  localStorage.removeItem("hl_token");
  showAuth();
});

// ─── NAV ────────────────────────────────────────────────────
document.querySelectorAll(".nav-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".nav-tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(`panel-${tab.dataset.panel}`).classList.add("active");
    document.getElementById("header").style.display = tab.dataset.panel === "logbook" ? "block" : "none";
    document.getElementById("savebar").style.display = tab.dataset.panel === "logbook" ? "flex" : "none";
    if (tab.dataset.panel === "calories") loadMeals();
    if (tab.dataset.panel === "analytics") loadAnalytics();
  });
});

document.getElementById("save-btn").addEventListener("click", saveAll);

// Calorie date nav
document.getElementById("cal-prev").addEventListener("click", () => {
  calSelectedDate.setDate(calSelectedDate.getDate() - 1);
  loadMeals();
});
document.getElementById("cal-next").addEventListener("click", () => {
  calSelectedDate.setDate(calSelectedDate.getDate() + 1);
  loadMeals();
});
document.getElementById("cal-today").addEventListener("click", () => {
  calSelectedDate = new Date();
  calSelectedDate.setHours(0, 0, 0, 0);
  loadMeals();
});

document.getElementById("add-meal-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const dateStr = toISODate(calSelectedDate);
  try {
    const result = await api("/meals", {
      method: "POST",
      body: JSON.stringify({
        date: dateStr,
        mealType: fd.get("mealType"),
        foodName: fd.get("foodName"),
        calories: fd.get("calories"),
        protein: fd.get("protein") || 0,
        carbs: fd.get("carbs") || 0,
        fat: fd.get("fat") || 0,
        serving: fd.get("serving"),
      }),
    });
    if (result.dayTotal && result.dayTotal.weekIndex >= 0) {
      const { weekIndex: wi, dayIndex: di } = result.dayTotal;
      if (data[wi]?.days[di]) {
        data[wi].days[di].cal = String(result.dayTotal.calories);
        data[wi].days[di].prot = String(result.dayTotal.protein);
        updateDayRow(wi, di);
      }
    }
    e.target.reset();
    await loadMeals();
  } catch (err) {
    alert(err.message);
  }
});

// ─── INIT ───────────────────────────────────────────────────
async function initApp(user) {
  applyUserProfile(user);
  showApp();

  const res = await api("/logbook");
  data = res.data;
  while (data.length < WEEKS) data.push(blankWeek());
  window.data = data;

  renderLogbook();
  document.getElementById("sync-status").textContent = "Synced";
}

async function boot() {
  if (!token) {
    showAuth();
    return;
  }
  try {
    const res = await api("/auth/me");
    const logbook = await api("/logbook");
    applyUserProfile(res.user);
    data = logbook.data;
    while (data.length < WEEKS) data.push(blankWeek());
    window.data = data;
    showApp();
    renderLogbook();
  } catch {
    token = null;
    localStorage.removeItem("hl_token");
    showAuth();
  }
}

boot();
