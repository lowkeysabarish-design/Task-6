"use strict";
// Orbit data API: accounts, tasks, announcements and mentor tools. Data is kept in a JSON file.
const fs = require("fs");
const path = require("path");
globalThis.crypto ??= require("node:crypto").webcrypto;

const TOKEN_TTL = 60 * 60 * 24 * 14;
const TASK_PRIORITIES = new Set(["low", "medium", "high"]);
const ITERATIONS = 100_000;

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function dbFile() {
  return process.env.DATA_FILE || path.join(__dirname, "data", "db.json");
}

function loadDb() {
  let db = null;
  try { db = JSON.parse(fs.readFileSync(dbFile(), "utf8")); } catch { /* first run */ }
  if (!db || !Array.isArray(db.users) || !Array.isArray(db.tasks)) db = { users: [], tasks: [] };
  if (!db.secret) db.secret = randomHex(32);
  if (!Array.isArray(db.announcements)) db.announcements = [];
  return db;
}

function saveDb(db) {
  const file = dbFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(db));
  fs.renameSync(file + ".tmp", file);
}

function randomHex(bytes) {
  const array = new Uint8Array(bytes);
  (globalThis.crypto || {}).getRandomValues ? crypto.getRandomValues(array)
    : array.forEach((_, i) => { array[i] = Math.floor(Math.random() * 256); });
  return Array.from(array, (b) => b.toString(16).padStart(2, "0")).join("");
}

function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `user-${Date.now()}-${randomHex(8)}`;
}

// Pure-JS SHA-256 fallback for webviews where crypto.subtle is unavailable.
function sha256Hex(message) {
  const K = [];
  for (let i = 2, n = 0; n < 64; i++) {
    let prime = true;
    for (let j = 2; j * j <= i; j++) if (i % j === 0) { prime = false; break; }
    if (prime) { K[n++] = (Math.cbrt(i) % 1 * 4294967296) | 0; }
  }
  const H = [];
  for (let i = 2, n = 0; n < 8; i++) {
    let prime = true;
    for (let j = 2; j * j <= i; j++) if (i % j === 0) { prime = false; break; }
    if (prime) { H[n++] = (Math.sqrt(i) % 1 * 4294967296) | 0; }
  }
  const bytes = Array.from(new TextEncoder().encode(message));
  const bitLength = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLength >>> (i * 8)) & 0xff);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < bytes.length; offset += 64) {
    const w = new Array(64);
    for (let i = 0; i < 16; i++) {
      w[i] = (bytes[offset + i * 4] << 24) | (bytes[offset + i * 4 + 1] << 16)
        | (bytes[offset + i * 4 + 2] << 8) | bytes[offset + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

async function passwordDigest(password, salt) {
  if (globalThis.crypto?.subtle) {
    try {
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", salt: encoder.encode(salt), iterations: ITERATIONS, hash: "SHA-256" }, key, 256);
      return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
    } catch { /* use the fallback below */ }
  }
  let digest = `${salt}:${password}`;
  for (let i = 0; i < 2000; i++) digest = sha256Hex(digest + salt);
  return digest;
}

function encodeToken(user, secret) {
  const payload = btoa(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL }));
  return `${payload}.${sha256Hex(payload + secret)}`;
}

function currentUser(db, token) {
  try {
    const [payload, signature, extra] = String(token || "").split(".");
    if (!payload || !signature || extra !== undefined) return null;
    if (sha256Hex(payload + db.secret) !== signature) return null;
    const claims = JSON.parse(atob(payload));
    if (!claims.sub || !Number.isFinite(claims.exp) || claims.exp < Date.now() / 1000) return null;
    return db.users.find((user) => user.id === claims.sub) || null;
  } catch {
    return null;
  }
}

function requireUser(db, token) {
  const user = currentUser(db, token);
  if (!user) throw httpError("Please sign in again.", 401);
  return user;
}

const publicUser = (user) => ({ id: user.id, email: user.email, name: user.name, role: user.role });

const taskFromRecord = (task) => ({
  id: task.id, title: task.title, course: task.course, dueDate: task.dueDate,
  reminderAt: task.reminderAt || "", priority: task.priority, completed: task.completed,
  completedAt: task.completedAt || "", archivedFromAll: task.archivedFromAll === true,
  createdAt: task.createdAt, updatedAt: task.updatedAt,
});

function validDate(value) {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match[1].split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const validCalendarDate = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!validCalendarDate) return false;
  if (match[2] === undefined) return true;
  return Number(match[2]) <= 23 && Number(match[3]) <= 59;
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatTaskDateTime(value) {
  if (typeof value !== "string" || !value) return "";
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(isDateOnly ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  const options = isDateOnly
    ? { month: "short", day: "numeric" }
    : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

function isTaskOverdue(value) {
  if (typeof value !== "string" || !value) return false;
  return value.includes("T")
    ? new Date(value).getTime() < Date.now()
    : value < localDateKey();
}

function taskDateTimeInput(value) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value || "") ? value : "";
}

function localStudyPlan(tasks, minutes, focus) {
  const unfinished = tasks.filter((task) => !task.completed).slice().sort((a, b) => {
    const dueOrder = (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31");
    const priorityOrder = { high: 0, medium: 1, low: 2 };
    return dueOrder || (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1);
  });
  const steps = [];
  let remaining = minutes;
  for (let index = 0; index < unfinished.length; index += 1) {
    if (remaining <= 0) break;
    const task = unfinished[index];
    const dueText = task.dueDate ? ` (finish by ${formatTaskDateTime(task.dueDate)})` : "";
    const block = Math.min(25, remaining);
    steps.push(`Spend ${block} minutes on ${task.title || "your next task"}${dueText}.`);
    remaining -= block;
    if (remaining >= 5 && index < unfinished.length - 1) {
      steps.push("Take a 5-minute screen break and reset your focus.");
      remaining -= 5;
    }
  }
  if (!steps.length) {
    steps.push(tasks.length
      ? "All your tasks are complete. Use the rest of this time to review or take a break."
      : "Add an assignment or goal first, then ask for a focused study plan.");
  }
  if (focus) steps.unshift(`Keep this goal in mind: ${focus}.`);
  return {
    summary: unfinished.length
      ? "Here’s a manageable plan based on your deadlines and the time you chose."
      : tasks.length
        ? "Your tasks are complete. Use this time to review or take a well-earned break."
        : "Your list is clear. You can use this time to review or take a well-earned break.",
    steps,
    minutes,
    provider: "local",
  };
}

async function register(details) {
  const db = loadDb();
  const body = details || {};
  const email = String(body.email || "").trim().toLowerCase();
  const name = String(body.name || "").trim();
  const password = body.password || "";
  const role = body.role || "student";
  if (typeof password !== "string") throw httpError("Password must be text.");
  if (!name || name.length > 70) throw httpError("Enter a name between 1 and 70 characters.");
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError("Enter a valid email address.");
  if (password.length < 10 || password.length > 256) throw httpError("Password must be between 10 and 256 characters.");
  if (!["student", "mentor"].includes(role)) throw httpError("Choose a valid account role.");
  // No mentor invitation code is configured on a device-only app (same as a server with none set).
  const invite = process.env.MENTOR_INVITE_CODE;
  if (role === "mentor" && invite && String(body.inviteCode || "") !== invite) throw httpError("A valid mentor invitation code is required.", 403);
  if (db.users.some((user) => user.email === email)) throw httpError("An account with that email already exists.");

  const salt = randomHex(16);
  const user = {
    id: uuid(), email, name, role,
    passwordHash: await passwordDigest(password, salt),
    passwordSalt: salt,
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  saveDb(db);
  return { user: publicUser(user), token: encodeToken(user, db.secret) };
}

async function login(details) {
  const db = loadDb();
  const body = details || {};
  const email = String(body.email || "").trim().toLowerCase();
  const password = body.password || "";
  if (typeof password !== "string" || !email || password.length > 256) throw httpError("Enter your email and password.");
  const user = db.users.find((item) => item.email === email);
  if (!user || (await passwordDigest(password, user.passwordSalt)) !== user.passwordHash) {
    throw httpError("Email or password is incorrect.");
  }
  return { user: publicUser(user), token: encodeToken(user, db.secret) };
}

function saveTask(token, body) {
  const db = loadDb();
  const user = requireUser(db, token);
  body = body || {};
  const id = String(body.id || "");
  const title = String(body.title || "").trim();
  const course = String(body.course || "").trim();
  const dueDate = String(body.dueDate || "");
  const reminderAt = String(body.reminderAt || "");
  const priority = body.priority || "medium";
  const completed = body.completed ?? false;
  const completedAt = String(body.completedAt || "");
  const archivedFromAll = body.archivedFromAll ?? false;
  if (typeof completed !== "boolean") throw httpError("Task completion status is invalid.");
  if (typeof archivedFromAll !== "boolean") throw httpError("Task archive status is invalid.");
  if (completedAt && !Number.isFinite(Date.parse(completedAt))) throw httpError("Task completion time is invalid.");
  if (!id || id.length > 80) throw httpError("Task identifier is invalid.");
  if (title.length < 2 || title.length > 140) throw httpError("Task name must be between 2 and 140 characters.");
  if (course.length > 70) throw httpError("Course name must be 70 characters or fewer.");
  if (!TASK_PRIORITIES.has(priority)) throw httpError("Choose a valid task priority.");
  if (dueDate && !validDate(dueDate)) throw httpError("Enter a valid due date.");
  if (reminderAt && (!validDate(reminderAt) || !reminderAt.includes("T"))) {
    throw httpError("Enter a valid reminder date and time.");
  }

  const existing = db.tasks.find((task) => task.id === id);
  if (existing && existing.userId !== user.id) throw httpError("That task identifier is already in use.");
  const now = new Date().toISOString();
  const task = {
    id, userId: user.id, title, course, dueDate, reminderAt, priority, completed, completedAt, archivedFromAll,
    createdAt: existing ? existing.createdAt : String(body.createdAt || now).slice(0, 40),
    updatedAt: String(body.updatedAt || now).slice(0, 40),
  };
  if (existing) Object.assign(existing, task);
  else db.tasks.push(task);
  saveDb(db);
  return taskFromRecord(task);
}

function listTasks(token) {
  const db = loadDb();
  const user = requireUser(db, token);
  return db.tasks.filter((task) => task.userId === user.id).slice().sort((a, b) => {
    const dueA = a.dueDate || "9999-12-31";
    const dueB = b.dueDate || "9999-12-31";
    return dueA.localeCompare(dueB) || b.createdAt.localeCompare(a.createdAt);
  }).map(taskFromRecord);
}

function deleteTask(token, id) {
  const db = loadDb();
  const user = requireUser(db, token);
  const index = db.tasks.findIndex((task) => task.id === id && task.userId === user.id);
  if (index >= 0) {
    db.tasks.splice(index, 1);
    saveDb(db);
  }
  return { deleted: id };
}

function studyPlan(token, body) {
  const db = loadDb();
  const user = requireUser(db, token);
  const preferences = body || {};
  if (Array.isArray(preferences) || typeof preferences !== "object") throw httpError("Study preferences are invalid.");
  const minutes = preferences.minutes ?? 25;
  const focus = String(preferences.focus || "").trim().slice(0, 100);
  if (!Number.isInteger(minutes) || minutes < 10 || minutes > 240) throw httpError("Choose between 10 and 240 minutes.");
  const tasks = Array.isArray(preferences.tasks)
    ? preferences.tasks.filter((task) => task && typeof task.title === "string")
    : db.tasks.filter((task) => task.userId === user.id);
  return localStudyPlan(tasks, minutes, focus);
}


function requireMentor(db, token) {
  const user = requireUser(db, token);
  if (user.role !== "mentor") throw httpError("Mentor access only.", 403);
  return user;
}

function listStudents(token) {
  const db = loadDb();
  requireMentor(db, token);
  const today = new Date().toISOString().slice(0, 10);
  return db.users.filter((user) => user.role === "student").map((user) => {
    const tasks = db.tasks.filter((task) => task.userId === user.id);
    return {
      id: user.id, name: user.name, email: user.email, total: tasks.length,
      completed: tasks.filter((task) => task.completed).length,
      overdue: tasks.filter((task) => !task.completed && task.dueDate && task.dueDate.slice(0, 10) < today).length,
    };
  });
}

function listAnnouncements(token) {
  const db = loadDb();
  requireUser(db, token);
  return db.announcements.slice(-5).reverse().map(({ title, message, createdAt }) => ({ title, message, createdAt }));
}

function postAnnouncement(token, body) {
  const db = loadDb();
  const user = requireMentor(db, token);
  const title = String(body?.title || "").trim();
  const message = String(body?.message || "").trim();
  if (title.length < 2 || title.length > 80) throw httpError("Title must be between 2 and 80 characters.");
  if (message.length < 2 || message.length > 500) throw httpError("Message must be between 2 and 500 characters.");
  db.announcements.push({ id: uuid(), title, message, authorId: user.id, createdAt: new Date().toISOString() });
  saveDb(db);
  return { posted: true };
}

const api = {
  register, login,
  me: (token) => ({ user: publicUser(requireUser(loadDb(), token)) }),
  listTasks, saveTask, deleteTask, studyPlan,
  announcements: listAnnouncements, postAnnouncement, students: listStudents,
};

module.exports = { api };
