const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const db = require("./db");
const { signToken, authMiddleware } = require("./auth");

const app = express();
const PORT = process.env.PORT || 3000;
const WEEKS = 12;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

function getUserRow(id) {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    startDate: user.start_date,
    startWeight: user.start_weight,
    targets: {
      cal: user.target_cal,
      prot: user.target_prot,
      steps: user.target_steps,
      sleep: user.target_sleep,
    },
    programWeeks: user.program_weeks,
  };
}

function parseDate(str) {
  const d = new Date(str + "T00:00:00");
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatDate(d) {
  return d.toISOString().slice(0, 10);
}

function getDateForSlot(startDate, wi, di) {
  const d = parseDate(startDate);
  d.setDate(d.getDate() + wi * 7 + di);
  return formatDate(d);
}

function getWeekIndex(startDate, dateStr) {
  const start = parseDate(startDate);
  const target = parseDate(dateStr);
  const diff = Math.floor((target - start) / 86400000);
  return Math.floor(diff / 7);
}

function sleepHours(sleep, wake) {
  if (!sleep || !wake) return null;
  const [sh, sm] = sleep.split(":").map(Number);
  const [wh, wm] = wake.split(":").map(Number);
  let mins = wh * 60 + wm - (sh * 60 + sm);
  if (mins < 0) mins += 1440;
  return +(mins / 60).toFixed(1);
}

function blankDay() {
  return { cal: "", prot: "", steps: "", workout: false, wtype: "", sleep: "", wake: "", note: "" };
}

function buildLogbook(user) {
  const weeks = user.program_weeks || WEEKS;
  const data = Array.from({ length: weeks }, () => ({
    weight: "",
    days: Array.from({ length: 7 }, blankDay),
  }));

  const dayLogs = db
    .prepare("SELECT * FROM day_logs WHERE user_id = ? ORDER BY log_date")
    .all(user.id);

  for (const row of dayLogs) {
    const wi = getWeekIndex(user.start_date, row.log_date);
    if (wi < 0 || wi >= weeks) continue;
    const start = parseDate(user.start_date);
    const logDate = parseDate(row.log_date);
    const di = Math.floor((logDate - start) / 86400000) % 7;
    data[wi].days[di] = {
      cal: row.calories != null ? String(row.calories) : "",
      prot: row.protein != null ? String(row.protein) : "",
      steps: row.steps != null ? String(row.steps) : "",
      workout: !!row.workout,
      wtype: row.workout_type || "",
      sleep: row.sleep_time || "",
      wake: row.wake_time || "",
      note: row.note || "",
    };
  }

  const weights = db
    .prepare("SELECT week_number, weight FROM week_weights WHERE user_id = ?")
    .all(user.id);

  for (const row of weights) {
    if (row.week_number >= 0 && row.week_number < weeks && row.weight != null) {
      data[row.week_number].weight = String(row.weight);
    }
  }

  return data;
}

function syncLogbook(user, data) {
  const upsertDay = db.prepare(`
    INSERT INTO day_logs (user_id, log_date, calories, protein, steps, sleep_time, wake_time, workout, workout_type, note)
    VALUES (@user_id, @log_date, @calories, @protein, @steps, @sleep_time, @wake_time, @workout, @workout_type, @note)
    ON CONFLICT(user_id, log_date) DO UPDATE SET
      calories = excluded.calories,
      protein = excluded.protein,
      steps = excluded.steps,
      sleep_time = excluded.sleep_time,
      wake_time = excluded.wake_time,
      workout = excluded.workout,
      workout_type = excluded.workout_type,
      note = excluded.note
  `);

  const deleteDay = db.prepare("DELETE FROM day_logs WHERE user_id = ? AND log_date = ?");
  const upsertWeight = db.prepare(`
    INSERT INTO week_weights (user_id, week_number, weight)
    VALUES (@user_id, @week_number, @weight)
    ON CONFLICT(user_id, week_number) DO UPDATE SET weight = excluded.weight
  `);
  const deleteWeight = db.prepare("DELETE FROM week_weights WHERE user_id = ? AND week_number = ?");

  const isLogged = (d) => d.cal !== "" || d.prot !== "" || d.steps !== "" || d.workout || d.sleep || d.wake || d.note;

  const tx = db.transaction(() => {
    for (let wi = 0; wi < data.length; wi++) {
      const week = data[wi];
      if (week.weight !== "" && week.weight != null) {
        upsertWeight.run({ user_id: user.id, week_number: wi, weight: Number(week.weight) });
      } else {
        deleteWeight.run(user.id, wi);
      }

      for (let di = 0; di < 7; di++) {
        const d = week.days[di];
        const logDate = getDateForSlot(user.start_date, wi, di);
        if (!isLogged(d)) {
          deleteDay.run(user.id, logDate);
          continue;
        }
        upsertDay.run({
          user_id: user.id,
          log_date: logDate,
          calories: d.cal !== "" ? Number(d.cal) : null,
          protein: d.prot !== "" ? Number(d.prot) : null,
          steps: d.steps !== "" ? Number(d.steps) : null,
          sleep_time: d.sleep || null,
          wake_time: d.wake || null,
          workout: d.workout ? 1 : 0,
          workout_type: d.wtype || null,
          note: d.note || null,
        });
      }
    }
  });
  tx();
}

function computeAnalytics(user) {
  const T = {
    cal: user.target_cal,
    prot: user.target_prot,
    steps: user.target_steps,
    sleep: user.target_sleep,
  };

  const dayLogs = db
    .prepare("SELECT * FROM day_logs WHERE user_id = ? ORDER BY log_date")
    .all(user.id);

  const weights = db
    .prepare("SELECT week_number, weight FROM week_weights WHERE user_id = ? AND weight IS NOT NULL ORDER BY week_number")
    .all(user.id);

  const meals = db
    .prepare("SELECT * FROM meal_entries WHERE user_id = ? ORDER BY log_date DESC, created_at DESC")
    .all(user.id);

  const isLogged = (d) => d.calories != null || d.protein != null || d.steps != null;
  const calOk = (d) => d.calories != null && d.calories <= T.cal * 1.05;
  const protOk = (d) => d.protein != null && d.protein >= T.prot * 0.95;
  const stepsOk = (d) => d.steps != null && d.steps >= T.steps;
  const sleepOk = (d) => {
    const h = sleepHours(d.sleep_time, d.wake_time);
    return h != null && h >= T.sleep;
  };

  const loggedDays = dayLogs.filter(isLogged);
  const totalDays = (user.program_weeks || WEEKS) * 7;

  const latestWeight = weights.length ? weights[weights.length - 1].weight : null;
  const startWeight = user.start_weight;

  const weightTrend = weights.map((w) => ({
    week: w.week_number + 1,
    weight: w.weight,
    date: getDateForSlot(user.start_date, w.week_number, 0),
  }));

  const calorieTrend = loggedDays
    .filter((d) => d.calories != null)
    .map((d) => ({
      date: d.log_date,
      calories: d.calories,
      target: T.cal,
      onTarget: calOk(d),
      delta: d.calories - T.cal,
    }));

  const proteinTrend = loggedDays
    .filter((d) => d.protein != null)
    .map((d) => ({
      date: d.log_date,
      protein: d.protein,
      target: T.prot,
      onTarget: protOk(d),
    }));

  const stepsTrend = loggedDays
    .filter((d) => d.steps != null)
    .map((d) => ({
      date: d.log_date,
      steps: d.steps,
      target: T.steps,
      onTarget: stepsOk(d),
    }));

  const sleepTrend = dayLogs
    .filter((d) => d.sleep_time && d.wake_time)
    .map((d) => ({
      date: d.log_date,
      hours: sleepHours(d.sleep_time, d.wake_time),
      target: T.sleep,
      onTarget: sleepOk(d),
    }));

  const workoutsByWeek = {};
  for (const d of dayLogs.filter((x) => x.workout)) {
    const wi = getWeekIndex(user.start_date, d.log_date);
    if (wi < 0) continue;
    workoutsByWeek[wi] = (workoutsByWeek[wi] || 0) + 1;
  }

  const weeklyStats = [];
  for (let wi = 0; wi < (user.program_weeks || WEEKS); wi++) {
    const weekStart = getDateForSlot(user.start_date, wi, 0);
    const weekEnd = getDateForSlot(user.start_date, wi, 6);
    const weekDays = dayLogs.filter((d) => d.log_date >= weekStart && d.log_date <= weekEnd);
    const weekLogged = weekDays.filter(isLogged);
    if (!weekLogged.length) continue;

    const cals = weekLogged.filter((d) => d.calories != null).map((d) => d.calories);
    const prots = weekLogged.filter((d) => d.protein != null).map((d) => d.protein);

    weeklyStats.push({
      week: wi + 1,
      dateRange: `${weekStart} – ${weekEnd}`,
      daysLogged: weekLogged.length,
      workouts: weekDays.filter((d) => d.workout).length,
      calOnTarget: weekLogged.filter(calOk).length,
      protOnTarget: weekLogged.filter(protOk).length,
      stepsOnTarget: weekLogged.filter(stepsOk).length,
      avgCalories: cals.length ? Math.round(cals.reduce((a, b) => a + b, 0) / cals.length) : null,
      avgProtein: prots.length ? Math.round(prots.reduce((a, b) => a + b, 0) / prots.length) : null,
      weight: weights.find((w) => w.week_number === wi)?.weight ?? null,
    });
  }

  const mealTypes = ["breakfast", "lunch", "dinner", "snack"];
  const mealCalorieByType = {};
  const macroTotals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  const last30 = new Date();
  last30.setDate(last30.getDate() - 30);
  const recentMeals = meals.filter((m) => parseDate(m.log_date) >= last30);

  for (const type of mealTypes) mealCalorieByType[type] = 0;
  for (const m of recentMeals) {
    mealCalorieByType[m.meal_type] = (mealCalorieByType[m.meal_type] || 0) + m.calories;
    macroTotals.calories += m.calories;
    macroTotals.protein += m.protein;
    macroTotals.carbs += m.carbs;
    macroTotals.fat += m.fat;
  }

  const dailyMealTotals = {};
  for (const m of meals) {
    if (!dailyMealTotals[m.log_date]) {
      dailyMealTotals[m.log_date] = { calories: 0, protein: 0, meals: 0 };
    }
    dailyMealTotals[m.log_date].calories += m.calories;
    dailyMealTotals[m.log_date].protein += m.protein;
    dailyMealTotals[m.log_date].meals += 1;
  }

  const mealCalorieTrend = Object.entries(dailyMealTotals)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([date, v]) => ({ date, ...v, target: T.cal }));

  let currentStreak = 0;
  let bestStreak = 0;
  const sortedDates = [...new Set(dayLogs.filter(isLogged).map((d) => d.log_date))].sort();
  let prev = null;
  for (const date of sortedDates) {
    const d = parseDate(date);
    if (prev) {
      const diff = (d - prev) / 86400000;
      if (diff === 1) currentStreak++;
      else {
        bestStreak = Math.max(bestStreak, currentStreak);
        currentStreak = 1;
      }
    } else {
      currentStreak = 1;
    }
    prev = d;
  }
  bestStreak = Math.max(bestStreak, currentStreak);

  let calStreak = 0;
  let bestCalStreak = 0;
  for (const d of calorieTrend) {
    if (d.onTarget) {
      calStreak++;
      bestCalStreak = Math.max(bestCalStreak, calStreak);
    } else {
      calStreak = 0;
    }
  }

  return {
    overview: {
      daysLogged: loggedDays.length,
      totalDays,
      workouts: dayLogs.filter((d) => d.workout).length,
      calOnTrackPct: loggedDays.length
        ? Math.round((loggedDays.filter(calOk).length / loggedDays.length) * 100)
        : null,
      protOnTrackPct: loggedDays.length
        ? Math.round((loggedDays.filter(protOk).length / loggedDays.length) * 100)
        : null,
      stepsOnTrackPct: loggedDays.length
        ? Math.round((loggedDays.filter(stepsOk).length / loggedDays.length) * 100)
        : null,
      sleepOnTrackPct: sleepTrend.length
        ? Math.round((sleepTrend.filter((d) => d.onTarget).length / sleepTrend.length) * 100)
        : null,
      currentWeight: latestWeight,
      weightLost: latestWeight != null && startWeight != null ? +(startWeight - latestWeight).toFixed(1) : null,
      startWeight,
      avgCalories: calorieTrend.length
        ? Math.round(calorieTrend.reduce((a, b) => a + b.calories, 0) / calorieTrend.length)
        : null,
      avgProtein: proteinTrend.length
        ? Math.round(proteinTrend.reduce((a, b) => a + b.protein, 0) / proteinTrend.length)
        : null,
      totalMealsLogged: meals.length,
      loggingStreak: currentStreak,
      bestLoggingStreak: bestStreak,
      bestCalorieStreak: bestCalStreak,
    },
    weightTrend,
    calorieTrend,
    proteinTrend,
    stepsTrend,
    sleepTrend,
    weeklyStats,
    mealCalorieByType,
    macroBreakdown: macroTotals,
    mealCalorieTrend,
    targets: T,
  };
}

// ─── Auth ───────────────────────────────────────────────────
app.post("/api/auth/register", (req, res) => {
  const { email, password, name, startWeight, startDate } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }

  const hash = bcrypt.hashSync(password, 10);
  try {
    const result = db
      .prepare(
        `INSERT INTO users (email, password_hash, name, start_weight, start_date)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(email.toLowerCase().trim(), hash, name || "", startWeight || null, startDate || "2026-06-15");

    const user = getUserRow(result.lastInsertRowid);
    const token = signToken(user);
    res.json({ token, user: publicUser(user) });
  } catch (e) {
    if (e.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "Email already registered" });
    }
    throw e;
  }
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email.toLowerCase().trim());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  res.json({ token: signToken(user), user: publicUser(user) });
});

app.get("/api/auth/me", authMiddleware, (req, res) => {
  const user = getUserRow(req.user.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ user: publicUser(user) });
});

app.put("/api/auth/profile", authMiddleware, (req, res) => {
  const { name, startWeight, startDate, targets } = req.body;
  const user = getUserRow(req.user.id);
  if (!user) return res.status(404).json({ error: "User not found" });

  db.prepare(
    `UPDATE users SET
      name = COALESCE(?, name),
      start_weight = COALESCE(?, start_weight),
      start_date = COALESCE(?, start_date),
      target_cal = COALESCE(?, target_cal),
      target_prot = COALESCE(?, target_prot),
      target_steps = COALESCE(?, target_steps),
      target_sleep = COALESCE(?, target_sleep)
     WHERE id = ?`
  ).run(
    name ?? null,
    startWeight ?? null,
    startDate ?? null,
    targets?.cal ?? null,
    targets?.prot ?? null,
    targets?.steps ?? null,
    targets?.sleep ?? null,
    req.user.id
  );

  res.json({ user: publicUser(getUserRow(req.user.id)) });
});

// ─── Logbook ────────────────────────────────────────────────
app.get("/api/logbook", authMiddleware, (req, res) => {
  const user = getUserRow(req.user.id);
  res.json({ data: buildLogbook(user), user: publicUser(user) });
});

app.put("/api/logbook", authMiddleware, (req, res) => {
  const user = getUserRow(req.user.id);
  const { data } = req.body;
  if (!Array.isArray(data)) {
    return res.status(400).json({ error: "Invalid logbook data" });
  }
  syncLogbook(user, data);
  res.json({ ok: true });
});

// ─── Meals ──────────────────────────────────────────────────
app.get("/api/meals", authMiddleware, (req, res) => {
  const { date } = req.query;
  let rows;
  if (date) {
    rows = db
      .prepare("SELECT * FROM meal_entries WHERE user_id = ? AND log_date = ? ORDER BY created_at")
      .all(req.user.id, date);
  } else {
    rows = db
      .prepare("SELECT * FROM meal_entries WHERE user_id = ? ORDER BY log_date DESC, created_at DESC LIMIT 200")
      .all(req.user.id);
  }

  const meals = rows.map((r) => ({
    id: r.id,
    date: r.log_date,
    mealType: r.meal_type,
    foodName: r.food_name,
    calories: r.calories,
    protein: r.protein,
    carbs: r.carbs,
    fat: r.fat,
    serving: r.serving,
    createdAt: r.created_at,
  }));

  const totals = meals.reduce(
    (acc, m) => {
      acc.calories += m.calories;
      acc.protein += m.protein;
      acc.carbs += m.carbs;
      acc.fat += m.fat;
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0 }
  );

  res.json({ meals, totals });
});

app.post("/api/meals", authMiddleware, (req, res) => {
  const { date, mealType, foodName, calories, protein, carbs, fat, serving } = req.body;
  if (!date || !mealType || !foodName) {
    return res.status(400).json({ error: "Date, meal type, and food name are required" });
  }

  const result = db
    .prepare(
      `INSERT INTO meal_entries (user_id, log_date, meal_type, food_name, calories, protein, carbs, fat, serving)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      req.user.id,
      date,
      mealType,
      foodName,
      Number(calories) || 0,
      Number(protein) || 0,
      Number(carbs) || 0,
      Number(fat) || 0,
      serving || null
    );

  const meal = db.prepare("SELECT * FROM meal_entries WHERE id = ?").get(result.lastInsertRowid);

  const dayTotal = db
    .prepare(
      `SELECT COALESCE(SUM(calories),0) as calories, COALESCE(SUM(protein),0) as protein
       FROM meal_entries WHERE user_id = ? AND log_date = ?`
    )
    .get(req.user.id, date);

  const wi = getWeekIndex(getUserRow(req.user.id).start_date, date);
  const start = parseDate(getUserRow(req.user.id).start_date);
  const logDate = parseDate(date);
  const di = Math.floor((logDate - start) / 86400000) % 7;

  if (wi >= 0) {
    db.prepare(
      `INSERT INTO day_logs (user_id, log_date, calories, protein)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, log_date) DO UPDATE SET
         calories = excluded.calories,
         protein = excluded.protein`
    ).run(req.user.id, date, Math.round(dayTotal.calories), Math.round(dayTotal.protein));
  }

  res.json({
    meal: {
      id: meal.id,
      date: meal.log_date,
      mealType: meal.meal_type,
      foodName: meal.food_name,
      calories: meal.calories,
      protein: meal.protein,
      carbs: meal.carbs,
      fat: meal.fat,
      serving: meal.serving,
    },
    dayTotal: {
      calories: Math.round(dayTotal.calories),
      protein: Math.round(dayTotal.protein),
      weekIndex: wi,
      dayIndex: di,
    },
  });
});

app.delete("/api/meals/:id", authMiddleware, (req, res) => {
  const meal = db
    .prepare("SELECT * FROM meal_entries WHERE id = ? AND user_id = ?")
    .get(req.params.id, req.user.id);
  if (!meal) return res.status(404).json({ error: "Meal not found" });

  db.prepare("DELETE FROM meal_entries WHERE id = ?").run(req.params.id);

  const dayTotal = db
    .prepare(
      `SELECT COALESCE(SUM(calories),0) as calories, COALESCE(SUM(protein),0) as protein, COUNT(*) as count
       FROM meal_entries WHERE user_id = ? AND log_date = ?`
    )
    .get(req.user.id, meal.log_date);

  if (dayTotal.count === 0) {
    db.prepare(
      `UPDATE day_logs SET calories = NULL, protein = NULL WHERE user_id = ? AND log_date = ?`
    ).run(req.user.id, meal.log_date);
  } else {
    db.prepare(
      `UPDATE day_logs SET calories = ?, protein = ? WHERE user_id = ? AND log_date = ?`
    ).run(Math.round(dayTotal.calories), Math.round(dayTotal.protein), req.user.id, meal.log_date);
  }

  res.json({ ok: true, dayTotal: { calories: Math.round(dayTotal.calories), protein: Math.round(dayTotal.protein) } });
});

// ─── Health (for Railway / uptime checks) ─────────────────────
app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

// ─── Analytics ──────────────────────────────────────────────
app.get("/api/analytics", authMiddleware, (req, res) => {
  const user = getUserRow(req.user.id);
  res.json(computeAnalytics(user));
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Health Log server running on port ${PORT}`);
  if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
    console.warn("WARNING: JWT_SECRET is not set — set it in Railway Variables before going live.");
  }
});
