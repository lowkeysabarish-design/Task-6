/* Orbit - single-file bundle (no server, no ES modules). */
(function(){"use strict";
const TASK_REWARD_POINTS = Object.freeze({ high: 50, medium: 25, low: 10 });
function getTaskRewardPoints(priority) {
  return Object.prototype.hasOwnProperty.call(TASK_REWARD_POINTS, priority)
    ? TASK_REWARD_POINTS[priority]
    : TASK_REWARD_POINTS.medium;
}
function taskRewardSummary() {
  return `Low: ${getTaskRewardPoints("low")} points · Medium: ${getTaskRewardPoints("medium")} points · High: ${getTaskRewardPoints("high")} points`;
}
const REDEEMABLE_REWARDS = [
  { id: "reset-break", title: "10-minute reset", description: "Step away from your screen, stretch, and come back refreshed.", points: 50 },
  { id: "recharge-break", title: "20-minute recharge", description: "Take a guilt-free break after a focused study session.", points: 100 },
  { id: "choose-reward", title: "Pick your own reward", description: "Choose a small treat or activity that feels motivating to you.", points: 150 },
];
const REWARD_BADGES = [
  { id: "first-launch", title: "First launch", description: "Complete your first task.", tasks: 1 },
  { id: "building-momentum", title: "Building momentum", description: "Complete 5 tasks.", tasks: 5 },
  { id: "orbit-regular", title: "Orbit regular", description: "Complete 10 tasks.", tasks: 10 },
  { id: "focus-legend", title: "Focus legend", description: "Complete 25 tasks.", tasks: 25 },
];
const __m_store = (() => {
const TASKS_PREFIX = "orbit.tasks.";
const QUEUE_PREFIX = "orbit.queue.";
const USER_KEY = "orbit.user";
const TOKEN_KEY = "orbit.token";
const LOCAL_ONLY_KEY = "orbit.localOnly";
const LOCAL_USER_KEY = "orbit.localUser";

function changeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `change-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function readJson(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch (error) {
    console.error(`Could not read cached data for "${key}":`, error);
    return fallback;
  }
}

function emptyRewardState() {
  return { balance: 0, totalEarned: 0, completedTaskIds: [], redemptions: [] };
}

class RewardStore {
  constructor(userId) {
    this.key = `orbit.rewards.${userId}`;
  }

  getState() {
    const saved = readJson(this.key, null);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return emptyRewardState();
    return {
      balance: Number.isSafeInteger(saved.balance) && saved.balance >= 0 ? saved.balance : 0,
      totalEarned: Number.isSafeInteger(saved.totalEarned) && saved.totalEarned >= 0 ? saved.totalEarned : 0,
      completedTaskIds: Array.isArray(saved.completedTaskIds)
        ? [...new Set(saved.completedTaskIds.filter((id) => typeof id === "string"))]
        : [],
      redemptions: Array.isArray(saved.redemptions)
        ? saved.redemptions.filter((item) => item && typeof item.rewardId === "string"
          && Number.isSafeInteger(item.points) && item.points > 0
          && typeof item.redeemedAt === "string")
        : [],
    };
  }

  awardTask(taskId, priority) {
    if (typeof taskId !== "string" || !taskId) throw new Error("Task identifier is invalid.");
    const current = this.getState();
    if (current.completedTaskIds.includes(taskId)) return { state: current, awarded: false };

    const points = getTaskRewardPoints(priority);
    const updated = {
      ...current,
      balance: current.balance + points,
      totalEarned: current.totalEarned + points,
      completedTaskIds: [...current.completedTaskIds, taskId],
    };
    localStorage.setItem(this.key, JSON.stringify(updated));
    return { state: updated, awarded: true };
  }

  redeem(reward) {
    if (!reward || typeof reward.id !== "string" || !Number.isSafeInteger(reward.points) || reward.points <= 0) {
      throw new Error("That reward is invalid.");
    }
    const current = this.getState();
    if (current.balance < reward.points) throw new Error("You don’t have enough Orbit points for that reward yet.");

    const updated = {
      ...current,
      balance: current.balance - reward.points,
      redemptions: [...current.redemptions, {
        rewardId: reward.id,
        points: reward.points,
        redeemedAt: new Date().toISOString(),
      }],
    };
    localStorage.setItem(this.key, JSON.stringify(updated));
    return updated;
  }
}

const sessionStore = {
  getUser: () => readJson(USER_KEY, null),
  getToken: () => localStorage.getItem(TOKEN_KEY),
  isLocalOnly: () => localStorage.getItem(LOCAL_ONLY_KEY) === "1",
  getLocalUser: () => readJson(LOCAL_USER_KEY, null),
  saveLocalUser(user) {
    localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user));
  },
  saveSession({ user, token, localOnly = false }) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(LOCAL_ONLY_KEY, localOnly ? "1" : "0");
  },
  clearSession() {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(LOCAL_ONLY_KEY);
  },
};

class TaskStore {
  constructor(userId, syncEnabled = true) {
    this.tasksKey = `${TASKS_PREFIX}${userId}`;
    this.queueKey = `${QUEUE_PREFIX}${userId}`;
    this.syncEnabled = syncEnabled;
  }

  getTasks() {
    return readJson(this.tasksKey, []);
  }

  getQueue() {
    return readJson(this.queueKey, []);
  }

  saveTasks(tasks) {
    localStorage.setItem(this.tasksKey, JSON.stringify(tasks));
  }

  upsert(task) {
    const tasks = this.getTasks();
    const index = tasks.findIndex((item) => item.id === task.id);
    if (index < 0) tasks.unshift(task);
    else tasks[index] = task;
    this.saveTasks(tasks);

    if (this.syncEnabled) {
      const queue = this.getQueue().filter((item) => item.taskId !== task.id);
      queue.push({ changeId: changeId(), type: "save", taskId: task.id, task });
      localStorage.setItem(this.queueKey, JSON.stringify(queue));
    }
  }

  remove(id) {
    this.saveTasks(this.getTasks().filter((task) => task.id !== id));
    if (this.syncEnabled) {
      const queue = this.getQueue().filter((item) => item.taskId !== id);
      queue.push({ changeId: changeId(), type: "delete", taskId: id });
      localStorage.setItem(this.queueKey, JSON.stringify(queue));
    }
  }

  clearChange(changeId) {
    const queue = this.getQueue().filter((item) => item.changeId !== changeId);
    localStorage.setItem(this.queueKey, JSON.stringify(queue));
  }

  mergeRemote(remoteTasks) {
    const pendingIds = new Set(this.getQueue().map((item) => item.taskId));
    const localPending = this.getTasks().filter((task) => pendingIds.has(task.id));
    const merged = [...remoteTasks];
    for (const task of localPending) {
      const index = merged.findIndex((remote) => remote.id === task.id);
      if (index < 0) merged.push(task);
      else merged[index] = task;
    }
    this.saveTasks(merged);
    return merged;
  }
}

function newId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `task-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

return {sessionStore, TaskStore, RewardStore, newId};
})();
const __m_api = (() => {
async function call(method, path, token, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("The server could not be reached.");
  }
  let data = null;
  try { data = await response.json(); } catch { /* no JSON body */ }
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status}).`);
  return data;
}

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
  if (role === "mentor") throw httpError("A valid mentor invitation code is required.");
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



const api = {
  register: (details) => call("POST", "/register", null, details),
  login: (details) => call("POST", "/login", null, details),
  me: (token) => call("GET", "/me", token),
  listTasks: (token) => call("GET", "/tasks", token),
  saveTask: (token, task) => call("POST", "/tasks", token, task),
  deleteTask: (token, id) => call("DELETE", `/tasks/${encodeURIComponent(id)}`, token),
  announcements: (token) => call("GET", "/announcements", token),
  postAnnouncement: (token, details) => call("POST", "/announcements", token, details),
  students: (token) => call("GET", "/students", token),
  studyPlan: (token, preferences) => call("POST", "/study-plan", token, preferences),
};
return {api, validDate, localDateKey, formatTaskDateTime, isTaskOverdue, taskDateTimeInput, localStudyPlan};
})();
const __m_ui = (() => {
const {localDateKey, formatTaskDateTime, isTaskOverdue, taskDateTimeInput} = __m_api;
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatCoachMessage(value = "") {
  return escapeHtml(value)
    .replace(/\r\n?/g, "\n")
    .replace(/```[^\n]*\n?/g, "")
    .replace(/^#{1,3}\s+(.+)$/gm, "<strong>$1</strong>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .trim()
    .replace(/\n{2,}/g, "<br><br>")
    .replace(/\n/g, "<br>");
}

const icons = { dashboard: "⌂", tasks: "☷", coach: "✦", rewards: "★", mentor: "☺", planner: "◷", settings: "⚙" };

function brand() {
  return '<div class="brand"><span class="brand-mark">◉</span><span>orbit</span></div>';
}

function authFields(signUp, localAuth) {
  return `<form id="auth-form" novalidate>
    ${signUp ? `<div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" maxlength="70" required placeholder="e.g. Alex Morgan"></div>` : ""}
    <div class="field"><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required placeholder="you@school.edu"></div>
    <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="${signUp ? "new-password" : "current-password"}" minlength="${signUp ? "10" : "1"}" required placeholder="${signUp ? "At least 10 characters" : "Your password"}"></div>
    ${signUp && !localAuth ? `<div class="field"><label for="role">I’m joining as</label><select id="role" name="role"><option value="student">Student</option><option value="mentor">Mentor</option></select></div>
    <div class="field" id="invite-field" hidden><label for="inviteCode">Mentor invitation code (optional)</label><input id="inviteCode" name="inviteCode" autocomplete="off" placeholder="Only if your administrator gave you one"></div>` : ""}
    <p class="error-message" id="auth-error" role="alert"></p>
    <button class="button primary full" type="submit">${signUp ? "Create your account" : "Sign in to Orbit"} <span aria-hidden="true">→</span></button>
  </form>`;
}

function renderAuth({ signUp = false, resolvedTheme = "light", localAuth = false } = {}) {
  return `<div class="auth-page">
    <section class="auth-art">
      ${brand()}
      <button class="icon-button auth-theme-button" type="button" data-action="toggle-theme" title="Toggle color theme" aria-label="Toggle color theme">${resolvedTheme === "dark" ? "☀" : "☾"}</button>
      <div class="art-copy"><h1>Your semester, in orbit.</h1><p>A calmer way to plan assignments, stay on top of deadlines, and make progress one study session at a time.</p></div>
      <div class="art-note">A little structure goes a long way.</div>
    </section>
    <section class="auth-panel"><div class="auth-card">
      <p class="eyebrow">${localAuth ? "DEVICE ACCOUNT" : signUp ? "GET STARTED" : "WELCOME BACK"}</p>
      <h2>${signUp ? "Create your account" : "Good to see you"}</h2>
      <p class="auth-intro">${localAuth
        ? signUp ? "Create an account stored only in this browser." : "Sign in to your account stored on this device."
        : signUp ? "Set up your space and make your next study session count." : "Sign in to pick up right where you left off."}</p>
      ${authFields(signUp, localAuth)}
      <div class="auth-switch">${signUp ? "Already have an account?" : "New to Orbit?"} <button type="button" class="link-button" data-action="toggle-auth">${signUp ? "Sign in" : "Create an account"}</button></div>
      ${localAuth
        ? location.protocol === "file:" ? "" : `<button class="button secondary full" type="button" data-action="toggle-auth-mode">Use a server account instead</button>`
        : `<button class="button secondary full" type="button" data-action="toggle-auth-mode">Use a device-only account</button>`}
      <button class="button secondary full" type="button" data-action="continue-local">Use Orbit on this device</button>
      <div class="notice">${localAuth
        ? "Device accounts are stored only in this browser and never sync. Passwords are hashed, but this is not server-grade security; anyone with access to this browser profile may access the data."
        : "Device-only mode needs no account, server, or internet. Its data stays in this browser and does not sync. Account sign-in and mentor features require the Orbit server."}</div>
    </div></section>
  </div>`;
}

function taskRow(task, { showActions = false } = {}) {
  const due = task.dueDate ? formatTaskDateTime(task.dueDate) : "No due date";
  const dueLabel = typeof task.dueDate === "string" && task.dueDate.includes("T") ? "Finish by " : "Due ";
  const overdue = isTaskOverdue(task.dueDate) && !task.completed;
  const priority = ["low", "medium", "high"].includes(task.priority) ? task.priority : "medium";
  return `<article class="task-row">
    <input class="task-check" type="checkbox" aria-label="Mark ${escapeHtml(task.title)} complete" data-action="toggle-task" data-id="${escapeHtml(task.id)}" ${task.completed ? "checked" : ""}>
    <div class="task-main"><span class="task-title ${task.completed ? "completed" : ""}">${escapeHtml(task.title)}</span>
      <div class="task-meta"><span>${escapeHtml(task.course || "Personal")}</span><span class="tag ${priority}">${priority} priority</span><span>${overdue ? "Overdue · " : dueLabel}${escapeHtml(due)}</span>${task.reminderAt ? `<span>Reminder ${escapeHtml(formatTaskDateTime(task.reminderAt))}</span>` : ""}</div>
      ${showActions ? `<div class="task-schedule">
        <label>Finish by<input type="datetime-local" value="${escapeHtml(taskDateTimeInput(task.dueDate))}" data-task-field="dueDate" data-id="${escapeHtml(task.id)}"></label>
        <label>Reminder<input type="datetime-local" value="${escapeHtml(taskDateTimeInput(task.reminderAt))}" data-task-field="reminderAt" data-id="${escapeHtml(task.id)}"></label>
      </div>` : ""}
    </div>
    ${showActions ? `<button class="icon-button" type="button" title="Delete task" aria-label="Delete task" data-action="delete-task" data-id="${escapeHtml(task.id)}">×</button>` : ""}
  </article>`;
}

function emptyTasks(message = "Nothing on your list yet. Add a task to get started.") {
  return `<div class="empty-state"><div class="empty-icon">✦</div>${escapeHtml(message)}</div>`;
}

function navItems(active, role) {
  return ["dashboard", "tasks", "planner", "coach", "rewards", ...(role === "mentor" ? ["mentor"] : []), "settings"].map((item) => `
    <button class="nav-item ${active === item ? "active" : ""}" type="button" data-action="navigate" data-page="${item}">
      <span class="nav-icon" aria-hidden="true">${icons[item]}</span><span>${item === "coach" ? "Study coach" : item === "planner" ? "Study planner" : item === "mentor" ? "My students" : item[0].toUpperCase() + item.slice(1)}</span>
    </button>`).join("");
}

function shell(state, content) {
  const user = state.user;
  const name = escapeHtml(user.name || user.email);
  const initial = escapeHtml((user.name || user.email || "S").slice(0, 1).toUpperCase());
  const role = escapeHtml(user.role || "student");
  return `<div class="layout">
    <aside class="sidebar">${brand()}<p class="nav-label">Workspace</p><nav class="nav-list" aria-label="Main navigation">${navItems(state.page, user.role)}</nav>
      <div class="side-spacer"></div><div class="profile-mini"><div class="avatar">${initial}</div><div class="profile-info"><strong>${name}</strong><small>${role}</small></div></div>
    </aside>
    <main class="main-area">
      <header class="topbar"><div class="topbar-title">${state.page === "coach" ? "Your study companion" : `Good ${greeting()}, ${escapeHtml((user.name || "student").split(" ")[0])}`}</div>
        <div class="topbar-actions"><button class="icon-button theme-button" type="button" data-action="toggle-theme" title="Toggle dark mode" aria-label="Toggle dark mode">${state.resolvedTheme === "dark" ? "☀" : "☾"}</button><span class="connection-pill ${state.localOnly || !state.online ? "offline" : ""}"><span class="connection-dot"></span>${state.localOnly ? "Device only" : state.online ? "Synced" : "Offline mode"}</span><button class="button secondary" type="button" data-action="logout">Sign out</button></div>
      </header>
      <div class="content">${content}</div>
      <nav class="mobile-nav" aria-label="Mobile navigation">${navItems(state.page, user.role)}</nav>
    </main>
  </div>`;
}

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

function heading(eyebrow, title, description, button = "") {
  return `<div class="page-heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p>${description}</p></div>${button}</div>`;
}

function taskForm() {
  return `<form id="task-form" class="panel" novalidate>
    <div class="panel-header"><h2>Plan a task</h2><span class="hint">A small next step is enough.</span></div>
    <div class="field"><label for="task-title">Task name</label><input id="task-title" name="title" maxlength="140" required placeholder="e.g. Review biology lecture notes"></div>
    <div class="field"><label for="course">Course or project</label><input id="course" name="course" maxlength="70" placeholder="e.g. Biology 101"></div>
    <div class="field-pair">
      <div class="field"><label for="due-date">Finish by (date & time)</label><input id="due-date" name="dueDate" type="datetime-local"></div>
      <div class="field"><label for="reminder-at">Reminder (date & time)</label><input id="reminder-at" name="reminderAt" type="datetime-local"></div>
    </div>
    <div class="field"><label for="priority">Priority</label><select id="priority" name="priority"><option value="medium">Medium</option><option value="high">High</option><option value="low">Low</option></select></div>
    <p class="hint">Reminders appear while Orbit is open. Enable browser notifications in Settings to get a system alert.</p>
    <p class="error-message" id="task-error" role="alert"></p>
    <button class="button primary" type="submit">Add to my plan <span aria-hidden="true">→</span></button>
  </form>`;
}

function renderProgressDashboard(tasks, completed, percent) {
  const completedRecords = tasks.filter((task) => task.completed).map((task) => {
    const time = Date.parse(task.completedAt || task.updatedAt || "");
    const date = Number.isFinite(time) ? new Date(time) : null;
    return { task, date, dayKey: date ? localDateKey(date) : "" };
  });
  const countsByDay = new Map();
  for (const record of completedRecords) {
    if (record.dayKey) countsByDay.set(record.dayKey, (countsByDay.get(record.dayKey) || 0) + 1);
  }

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - 6 + index);
    return {
      date,
      key: localDateKey(date),
      label: new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date),
      count: countsByDay.get(localDateKey(date)) || 0,
    };
  });
  const weekTotal = days.reduce((total, day) => total + day.count, 0);
  const maxDayCount = Math.max(1, ...days.map((day) => day.count));
  const completionDays = new Set(completedRecords.map((record) => record.dayKey).filter(Boolean));
  const streakDate = new Date();
  streakDate.setHours(0, 0, 0, 0);
  if (!completionDays.has(localDateKey(streakDate))) streakDate.setDate(streakDate.getDate() - 1);
  let streak = 0;
  while (completionDays.has(localDateKey(streakDate))) {
    streak += 1;
    streakDate.setDate(streakDate.getDate() - 1);
  }

  const bars = days.map((day, index) => {
    const height = day.count ? Math.max(10, Math.round((day.count / maxDayCount) * 100)) : 0;
    return `<div class="weekly-chart-day" role="img" aria-label="${day.count} tasks completed on ${escapeHtml(day.label)}">
      <span class="weekly-chart-count">${day.count}</span>
      <div class="weekly-chart-track"><div class="weekly-chart-bar" style="--bar-height:${height}%;--bar-delay:${index * 65}ms"></div></div>
      <span class="weekly-chart-label">${escapeHtml(day.label)}</span>
    </div>`;
  }).join("");
  const recentWins = completedRecords.slice().sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0)).slice(0, 3);
  const recentItems = recentWins.map(({ task, date }) => `<li>
      <span class="recent-win-check" aria-hidden="true">✓</span>
      <span class="recent-win-copy"><strong>${escapeHtml(task.title)}</strong><small>${date ? `Completed ${escapeHtml(formatTaskDateTime(date.toISOString()))}` : "Completed"}</small></span>
    </li>`).join("");
  const streakLabel = `${streak} ${streak === 1 ? "day" : "days"}`;

  return `<div class="progress-dashboard">
    <section class="panel progress-panel">
      <div class="panel-header"><h2>Your momentum</h2><span class="hint">A little progress adds up</span></div>
      <div class="progress-panel-layout">
        <div class="progress-overview">
          <div class="progress-ring" role="img" aria-label="${percent}% of tasks completed">
            <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="progress-ring-track" cx="60" cy="60" r="48" pathLength="100"></circle><circle class="progress-ring-value" cx="60" cy="60" r="48" pathLength="100" style="--ring-offset:${100 - percent}"></circle></svg>
            <div class="progress-ring-label"><strong>${percent}%</strong><span>complete</span></div>
          </div>
          <div class="progress-copy">
            <strong>${completed} of ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} complete</strong>
            <p>${completed ? "Every finished task is progress worth celebrating." : "Complete a task to start building your progress trail."}</p>
            <div class="progress-highlights">
              <div><strong>${weekTotal}</strong><span>last 7 days</span></div>
              <div><strong>🔥 ${streakLabel}</strong><span>current streak</span></div>
            </div>
          </div>
        </div>
        <div class="weekly-activity">
          <div class="weekly-activity-heading"><strong>Daily completions</strong><span>Last 7 days</span></div>
          <div class="weekly-chart">${bars}</div>
        </div>
      </div>
    </section>
    <section class="panel recent-wins-panel">
      <div class="panel-header"><h2>Recent wins</h2><span class="hint">Keep your momentum</span></div>
      ${recentItems ? `<ol class="recent-wins-list">${recentItems}</ol>` : `<div class="progress-empty"><span aria-hidden="true">✦</span><strong>Your next win starts small.</strong><p>Check off a task to see it here.</p></div>`}
    </section>
  </div>`;
}

function onboardingCard(state) {
  if (localStorage.getItem(`orbit.onboarded.${state.user.id}`)) return "";
  return `<section class="panel"><h2>Welcome to Orbit</h2><ol><li>Add your first task in Tasks.</li><li>Turn on reminders in Settings.</li><li>Ask the AI study coach to plan your session.</li></ol><button class="button primary" type="button" data-action="finish-onboarding">Got it</button></section>`;
}

function renderMentor(state) {
  const rows = (state.students || []).map((s) => `<div class="setting-line"><div><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.email)}</small></div><span class="tag">${s.completed}/${s.total} done${s.overdue ? `, ${s.overdue} overdue` : ""}</span></div>`).join("")
    || `<div class="empty-state">No students have signed up yet.</div>`;
  const content = `${heading("MENTOR", "Your students", "See progress and share announcements.")}
    <section class="panel"><h2>Students</h2>${rows}</section>
    <form id="announcement-form" class="panel" novalidate><h2>Post an announcement</h2>
      <div class="field"><label for="ann-title">Title</label><input id="ann-title" name="title" maxlength="80" required></div>
      <div class="field"><label for="ann-message">Message</label><textarea id="ann-message" name="message" maxlength="500" required></textarea></div>
      <p class="error-message" id="announcement-error" role="alert"></p>
      <button class="button primary" type="submit">Post announcement</button></form>`;
  return shell(state, content);
}

function renderDashboard(state) {
  const tasks = state.tasks;
  const pending = tasks.filter((task) => !task.completed);
  const dueSoon = pending.filter((task) => task.dueDate && task.dueDate.slice(0, 10) <= addDays(7));
  const completed = tasks.filter((task) => task.completed).length;
  const percent = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  const firstName = escapeHtml((state.user.name || "there").split(" ")[0]);
  const announcement = state.announcements?.length
    ? state.announcements.map((item) => `<div class="announcement"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message)}</p></div>`).join("")
    : `<div class="empty-state">No new announcements. You're all caught up.</div>`;
  const list = pending.slice().sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999")).slice(0, 4);
  const content = `${onboardingCard(state)}${heading("YOUR OVERVIEW", `Welcome, ${firstName}`, "Here’s what’s happening with your studies today.")}
    <section class="welcome-card"><div><h2>Make room for focused progress</h2><p>Choose one task, give it your attention, and let the rest wait for a moment.</p></div><button class="button" type="button" data-action="navigate" data-page="coach">Plan a study session <span aria-hidden="true">✦</span></button></section>
    <div class="stat-grid">
      <article class="stat-card"><span class="stat-label">Tasks in progress</span><strong class="stat-value">${pending.length}</strong><div class="stat-caption">A little at a time adds up</div></article>
      <article class="stat-card"><span class="stat-label">Coming up this week</span><strong class="stat-value">${dueSoon.length}</strong><div class="stat-caption">Deadlines in the next 7 days</div></article>
      <article class="stat-card"><span class="stat-label">Semester progress</span><strong class="stat-value">${percent}%</strong><div class="stat-caption">${completed} tasks completed</div></article>
    </div>
    ${renderProgressDashboard(tasks, completed, percent)}
    <div class="dashboard-grid">
      <section class="panel"><div class="panel-header"><h2>Up next</h2><button class="text-link" type="button" data-action="navigate" data-page="tasks">View all tasks →</button></div>
        <div class="task-list">${list.length ? list.map((task) => taskRow(task)).join("") : emptyTasks()}</div>
      </section>
      <div>
        <section class="panel rewards-preview"><div class="panel-header"><h2>Your rewards</h2><button class="text-link" type="button" data-action="navigate" data-page="rewards">View rewards →</button></div>
          <div class="reward-preview-points">★ ${state.rewards.balance} <span>Orbit points</span></div>
          <p>Earn points by task priority: ${taskRewardSummary()}. Complete tasks to build toward a useful reward.</p>
        </section>
        <section class="panel announcement-panel"><div class="panel-header"><h2>Updates</h2></div>${announcement}</section>
      </div>
    </div>`;
  return shell(state, content);
}

function renderTasks(state) {
  const filters = ["all", "active", "completed"];
  const visible = visibleTasksForFilter(state.tasks, state.filter);
  const filterButtons = filters.map((filter) => `<button class="filter-button ${state.filter === filter ? "active" : ""}" type="button" data-action="filter" data-filter="${filter}">${filter[0].toUpperCase() + filter.slice(1)}</button>`).join("");
  const content = `${heading("YOUR WORKSPACE", "Tasks & deadlines", `Set a finish-by time and reminder for each task below. When you finish, check its box to earn points (${taskRewardSummary()}); Orbit can’t verify work automatically.`, '<button class="button primary" type="button" data-action="focus-task">＋ New task</button>')}
    <div class="task-filters">${filterButtons}</div><p class="task-archive-note">When you add a task, the oldest completed task leaves All and stays in Completed.</p>
    <div class="dashboard-grid"><section class="panel tasks-panel"><div class="panel-header"><h2>${visible.length} ${visible.length === 1 ? "task" : "tasks"}</h2><span class="hint">${state.localOnly || !state.online ? "Changes saved on this device" : "Changes sync automatically"}</span></div>
      <div class="task-list">${visible.length ? visible.map((task) => taskRow(task, { showActions: true })).join("") : emptyTasks("No tasks match this filter.")}</div>
    </section><div id="task-form-container">${taskForm()}</div></div>`;
  return shell(state, content);
}

function visibleTasksForFilter(tasks, filter) {
  return tasks.filter((task) => filter === "all"
    ? !task.archivedFromAll
    : filter === "active" ? !task.completed : task.completed);
}

function renderStudyPlan(state) {
  const result = state.studyPlan
    ? `<div class="study-plan-result" role="status"><strong>${escapeHtml(state.studyPlan.summary)}</strong><ol>${state.studyPlan.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join("")}</ol><small>Available time: ${state.studyPlan.minutes} minutes</small></div>`
    : "";
  return `<section class="panel study-planner"><div class="panel-header"><h2>Plan a study session</h2><span class="hint">A fast plan, based on your tasks</span></div>
    <p>Choose how much time you have. Orbit orders unfinished tasks by finish-by time and priority, with focused 25-minute blocks and short breaks.</p>
    <form id="study-plan-form" novalidate>
      <div class="field-pair">
        <div class="field"><label for="study-minutes">Available study time (minutes)</label><input id="study-minutes" name="minutes" type="number" min="10" max="240" step="5" value="45" required></div>
        <div class="field"><label for="study-focus">Session goal (optional)</label><input id="study-focus" name="focus" maxlength="100" placeholder="e.g. Prepare for Friday’s quiz"></div>
      </div>
      <p class="error-message" id="study-plan-error" role="alert">${escapeHtml(state.studyPlanError || "")}</p>
      <button class="button primary" type="submit" ${state.studyPlanBusy ? "disabled" : ""}>${state.studyPlanBusy ? "Building plan…" : "Build my plan"} <span aria-hidden="true">→</span></button>
    </form>${result}
  </section>`;
}

function renderRewards(state) {
  const completedTasks = state.rewards.completedTaskIds.length;
  const nextBadge = REWARD_BADGES.find((badge) => completedTasks < badge.tasks);
  const previousThreshold = REWARD_BADGES.slice().reverse().find((badge) => completedTasks >= badge.tasks)?.tasks || 0;
  const badgeProgress = nextBadge
    ? Math.max(0, Math.min(100, Math.round(((completedTasks - previousThreshold) / (nextBadge.tasks - previousThreshold)) * 100)))
    : 100;
  const earnedBadges = REWARD_BADGES.filter((badge) => completedTasks >= badge.tasks).length;
  const badges = REWARD_BADGES.map((badge) => {
    const earned = completedTasks >= badge.tasks;
    return `<article class="reward-badge ${earned ? "earned" : "locked"}">
      <span class="reward-badge-icon" aria-hidden="true">${earned ? "★" : "☆"}</span>
      <div><strong>${escapeHtml(badge.title)}</strong><p>${escapeHtml(badge.description)}</p></div>
      <span class="tag">${earned ? "Earned" : `${badge.tasks} ${badge.tasks === 1 ? "task" : "tasks"}`}</span>
    </article>`;
  }).join("");
  const rewardCards = REDEEMABLE_REWARDS.map((reward) => {
    const canRedeem = state.rewards.balance >= reward.points;
    const pointsNeeded = reward.points - state.rewards.balance;
    return `<article class="reward-card">
      <div class="reward-card-icon" aria-hidden="true">✦</div>
      <div class="reward-card-copy"><strong>${escapeHtml(reward.title)}</strong><p>${escapeHtml(reward.description)}</p></div>
      <span class="reward-cost">${reward.points} points</span>
      <button class="button ${canRedeem ? "primary" : "secondary"}" type="button" data-action="redeem-reward" data-reward-id="${escapeHtml(reward.id)}" ${canRedeem ? "" : "disabled"}>
        ${canRedeem ? "Redeem reward" : `Earn ${pointsNeeded} more`}
      </button>
    </article>`;
  }).join("");
  const history = state.rewards.redemptions.slice(-5).reverse().map((redemption) => {
    const reward = REDEEMABLE_REWARDS.find((item) => item.id === redemption.rewardId);
    const date = new Date(redemption.redeemedAt);
    const dateText = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
    return `<li><span>${escapeHtml(reward?.title || "Reward redeemed")}</span><span>−${redemption.points} points · ${escapeHtml(dateText)}</span></li>`;
  }).join("");
  const content = `${heading("A LITTLE EXTRA MOTIVATION", "Your rewards", "Celebrate your progress with points, milestones, and well-earned breaks.")}
    <div class="reward-summary">
      <section class="panel reward-balance"><div class="reward-balance-main"><span class="eyebrow">AVAILABLE TO SPEND</span><strong>★ ${state.rewards.balance}</strong><small>${state.rewards.totalEarned} points earned in total</small></div>
        <div class="reward-progress"><div class="progress-note"><span>${nextBadge ? `Next badge: ${escapeHtml(nextBadge.title)}` : "All badges earned!"}</span><span>${nextBadge ? `${completedTasks}/${nextBadge.tasks} tasks` : `${completedTasks} tasks`}</span></div><div class="progress-track"><div class="progress-fill" style="width:${badgeProgress}%"></div></div><small>Points per completed task — ${taskRewardSummary()}.</small></div>
      </section>
      <section class="panel reward-count"><span class="eyebrow">MILESTONES</span><strong>${completedTasks}</strong><small>tasks completed · ${earnedBadges} of ${REWARD_BADGES.length} badges earned</small></section>
    </div>
    <section class="panel reward-section"><div class="panel-header"><h2>Milestone badges</h2><span class="hint">${earnedBadges}/${REWARD_BADGES.length} unlocked</span></div><div class="reward-badges">${badges}</div></section>
    <section class="panel reward-section"><div class="panel-header"><h2>Redeem your points</h2><span class="hint">Pick a reward that helps you recharge.</span></div><div class="reward-catalog">${rewardCards}</div></section>
    ${history ? `<section class="panel reward-section"><div class="panel-header"><h2>Recently redeemed</h2></div><ul class="reward-history">${history}</ul></section>` : ""}`;
  return shell(state, content);
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function plannerList(state, name) {
  try { return JSON.parse(localStorage.getItem(`orbit.${name}.${state.user.id}`)) || []; } catch { return []; }
}

function clock(time) {
  const hour = Number(time.slice(0, 2));
  return `${hour % 12 || 12}:${time.slice(3, 5)} ${hour >= 12 ? "PM" : "AM"}`;
}

function dayItems(state, dateKey) {
  const weekday = new Date(`${dateKey}T12:00:00`).getDay();
  const items = plannerList(state, "sessions").filter((s) => Number(s.day) === weekday)
    .map((s) => ({ time: s.start, text: `${s.subject}, ${clock(s.start)}, ${s.mins} min`, kind: "Study" }));
  state.tasks.filter((t) => !t.completed && t.dueDate && t.dueDate.slice(0, 10) === dateKey)
    .forEach((t) => items.push({ time: t.dueDate.slice(11, 16) || "23:59", text: `${t.title} is due`, kind: "Task" }));
  plannerList(state, "exams").filter((x) => x.date === dateKey)
    .forEach((x) => items.push({ time: x.time, text: `${x.subject} exam at ${clock(x.time)}`, kind: "Exam" }));
  return items.sort((a, b) => a.time.localeCompare(b.time));
}

function plannerRows(items) {
  return items.map((i) => `<div class="setting-line"><div><strong>${escapeHtml(i.text)}</strong></div><span class="tag">${i.kind}</span></div>`).join("");
}

function renderPlanner(state) {
  const sessions = plannerList(state, "sessions").sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7) || a.start.localeCompare(b.start));
  const exams = plannerList(state, "exams").sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  let timeline;
  if (state.plannerView === "week") {
    const monday = new Date();
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    timeline = [...Array(7)].map((_, i) => {
      const d = new Date(monday); d.setDate(monday.getDate() + i);
      const rows = plannerRows(dayItems(state, localDateKey(d)));
      return `<h3>${DAY_NAMES[d.getDay()]} ${d.getDate()}</h3>${rows || `<div class="empty-state">Nothing planned.</div>`}`;
    }).join("");
  } else {
    timeline = plannerRows(dayItems(state, localDateKey())) || `<div class="empty-state">Nothing planned for today. Add a study session below.</div>`;
  }
  const dayOptions = [1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}">${DAY_NAMES[d]}</option>`).join("");
  const table = state.timetable
    ? `<table><tr><th>Time</th><th>Subject</th><th>After</th></tr>${state.timetable.map((r) => `<tr><td>${r.time}</td><td>${escapeHtml(r.subject)}</td><td>${r.brk} min break</td></tr>`).join("")}</table><small>Subjects with closer exams get more sessions. Starts at 16:00.</small>` : "";
  const content = `${heading("PLANNER", "Study planner", "Your sessions, deadlines and exams in one place.")}
    <section class="panel"><div class="panel-header"><h2>${state.plannerView === "week" ? "This week" : "Today"}</h2>
      <div><button class="button secondary" type="button" data-action="planner-view" data-view="day">Day</button> <button class="button secondary" type="button" data-action="planner-view" data-view="week">Week</button></div></div>${timeline}</section>
    <form id="session-form" class="panel" novalidate><h2>Add a study session</h2>
      <div class="field"><label for="s-subject">Subject</label><input id="s-subject" name="subject" maxlength="60" required></div>
      <div class="field"><label for="s-day">Day</label><select id="s-day" name="day">${dayOptions}</select></div>
      <div class="field"><label for="s-start">Start time</label><input id="s-start" name="start" type="time" required></div>
      <div class="field"><label for="s-mins">Minutes</label><input id="s-mins" name="mins" type="number" min="15" max="240" step="5" value="45" required></div>
      <p class="error-message" id="session-error" role="alert"></p><button class="button primary" type="submit">Add session</button>
      ${sessions.map((s) => `<div class="setting-line"><div><strong>${escapeHtml(s.subject)}</strong><small>${DAY_NAMES[s.day]}, ${clock(s.start)}, ${s.mins} min</small></div><button class="button secondary" type="button" data-action="delete-session" data-id="${escapeHtml(s.id)}">Remove</button></div>`).join("")}</form>
    <form id="exam-form" class="panel" novalidate><h2>Exam reminders</h2>
      <div class="field"><label for="e-subject">Exam subject</label><input id="e-subject" name="subject" maxlength="60" required></div>
      <div class="field"><label for="e-date">Exam date</label><input id="e-date" name="date" type="date" required></div>
      <div class="field"><label for="e-time">Exam time</label><input id="e-time" name="time" type="time" value="09:00" required></div>
      <div class="field"><label for="e-lead">Remind me</label><select id="e-lead" name="lead"><option value="1">1 day before</option><option value="2">2 days before</option><option value="7">7 days before</option></select></div>
      <p class="error-message" id="exam-error" role="alert"></p><button class="button primary" type="submit">Add exam</button>
      ${exams.map((x) => `<div class="setting-line"><div><strong>${escapeHtml(x.subject)}</strong><small>${escapeHtml(x.date)} ${clock(x.time)}, reminder ${x.lead} day${x.lead > 1 ? "s" : ""} before${x.notified ? " (sent)" : ""}</small></div><button class="button secondary" type="button" data-action="delete-exam" data-id="${escapeHtml(x.id)}">Remove</button></div>`).join("")}</form>
    <form id="generator-form" class="panel" novalidate><h2>Timetable builder</h2>
      <div class="field"><label for="g-hours">Study hours today</label><input id="g-hours" name="hours" type="number" min="1" max="12" value="3" required></div>
      <div class="field"><label for="g-break">Break length (minutes)</label><input id="g-break" name="brk" type="number" min="5" max="30" value="10" required></div>
      <div class="field"><label for="g-subjects">Subjects (optional exam date after a colon)</label><input id="g-subjects" name="subjects" placeholder="Maths:2026-12-30, Physics, English" required></div>
      <p class="error-message" id="generator-error" role="alert"></p><button class="button primary" type="submit">Build timetable</button>${table}</form>
    <section class="panel"><h2>Reminders</h2><p>Task reminders use the reminder time you set when adding a task. Exam reminders appear here and as notifications when enabled in Settings.</p><button class="button secondary" type="button" data-action="test-reminder">Send test reminder</button></section>`;
  return shell(state, content);
}

function renderCoach(state) {
  const messages = state.aiMessages.length
    ? state.aiMessages.map((m) => `<div class="chat-message ${m.role}">${formatCoachMessage(m.content)}</div>`).join("")
    : `<div class="empty-state">Ask about your tasks, deadlines, exams or study tips.</div>`;
  const chips = ["What is overdue?", "What should I study today?", "How am I doing?", "Give me focus tips"]
    .map((q) => `<button class="button secondary" type="button" data-action="ask" data-q="${q}">${q}</button>`).join(" ");
  return shell(state, `${heading("STUDY COACH", "Ask Orbit", "Answers come from your own tasks and exams using built-in rules. Nothing leaves your device.")}
    <section class="panel">${messages}<div>${chips}</div>
      <form id="chat-form" class="chat-form" novalidate><div class="field"><label class="sr-only" for="chat-question">Ask Orbit</label><textarea id="chat-question" name="question" maxlength="300" required placeholder="Ask about your tasks…"></textarea></div>
      <button class="button primary" type="submit">Ask Orbit</button></form></section>`);
}

function renderSettings(state) {
  const content = `${heading("MAKE IT YOURS", "Settings", "Tune your study space to work the way you do.")}
    <div class="settings-grid"><div>
      <section class="panel settings-section"><h2>Study coach</h2><p>Orbit answers using built-in rules and your own tasks. No AI service is used and nothing leaves your device.</p></section>
      <section class="panel settings-section"><h2>Appearance</h2><p>Choose a theme that feels comfortable for your eyes.</p>
        <div class="theme-options" role="radiogroup" aria-label="Appearance">
          <button class="theme-option ${state.theme === "light" ? "active" : ""}" type="button" role="radio" aria-checked="${state.theme === "light"}" data-action="set-theme" data-theme="light"><span class="theme-swatch light"></span><strong>Light</strong></button>
          <button class="theme-option ${state.theme === "dark" ? "active" : ""}" type="button" role="radio" aria-checked="${state.theme === "dark"}" data-action="set-theme" data-theme="dark"><span class="theme-swatch dark"></span><strong>Dark</strong></button>
          <button class="theme-option ${state.theme === "system" ? "active" : ""}" type="button" role="radio" aria-checked="${state.theme === "system"}" data-action="set-theme" data-theme="system"><span class="theme-swatch system"></span><strong>System</strong></button>
        </div>
      </section>
      <section class="panel settings-section"><h2>Reminders</h2><p>Per-task reminders appear while Orbit is open. Enable browser notifications for system alerts.</p>
        <div class="setting-line"><div><strong>Task reminders</strong><small>${state.notifications ? "Notifications are enabled on this device." : "Turn on reminders in your browser."}</small></div><button class="button secondary" type="button" data-action="notifications">${state.notifications ? "Enabled" : "Enable"}</button></div>
      </section>
      <section class="panel settings-section"><h2>Account & access</h2><p>${state.localOnly ? "This local profile is stored only in this browser and cannot use mentor features." : "Mentor accounts are invitation-only. Your tasks and study plans are private to your account."}</p>
        <div class="setting-line"><div><strong>Signed in as ${escapeHtml(state.user.email)}</strong><small>Role: ${escapeHtml(state.user.role || "student")}</small></div><span class="tag">${escapeHtml(state.user.role || "student")}</span></div>
      </section>
    </div><aside class="panel settings-section"><h2>${state.localOnly ? "Device-only storage" : "Offline & sync"}</h2><p>${state.localOnly ? "Your data is saved in this browser. It never syncs to a server." : "Orbit keeps a copy of your tasks on this device. New changes queue safely while you’re offline and sync when your connection returns."}</p>
        <div class="setting-line"><div><strong>${state.tasks.length} tasks saved here</strong><small>${state.localOnly ? "Stored only on this device; no sync is configured." : state.queueSize ? `${state.queueSize} changes waiting to sync` : "Your latest changes are synced."}</small></div><span class="connection-pill ${state.localOnly || !state.online ? "offline" : ""}"><span class="connection-dot"></span>${state.localOnly ? "Device only" : state.online ? "Online" : "Offline"}</span></div>
        <div class="notice">${state.localOnly ? "This data belongs to this browser profile. Removing its browser data will erase it." : "For shared or public devices, sign out when you’re finished. Local task data is cleared only when you remove site data from your browser."}</div>
      </aside></div>`;
  return shell(state, content);
}

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}

return {escapeHtml, formatCoachMessage, renderPlanner, renderMentor, renderAuth, renderDashboard, renderTasks, renderCoach, renderRewards, renderSettings};
})();
const __m_app = (() => {
const {api, validDate, localDateKey, localStudyPlan} = __m_api;
const {newId, sessionStore, TaskStore, RewardStore} = __m_store;
const {formatCoachMessage, renderPlanner, renderMentor, renderAuth, renderCoach, renderDashboard, renderRewards, renderSettings, renderTasks} = __m_ui;

const root = document.querySelector("#app");
const THEME_KEY = "orbit.theme";
const storedTheme = localStorage.getItem(THEME_KEY);
const initialTheme = ["light", "dark", "system"].includes(storedTheme) ? storedTheme : "system";
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function resolvedTheme(theme = state.theme) {
  return theme === "system" ? (systemDark.matches ? "dark" : "light") : theme;
}

function applyTheme(theme) {
  const resolved = resolvedTheme(theme);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  if (typeof state !== "undefined") state.resolvedTheme = resolved;
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute("content", resolved === "dark" ? "#141722" : "#4f46e5");
}

const state = {
  user: null,
  token: null,
  localOnly: false,
  localAuth: location.protocol === "file:",
  store: null,
  rewardStore: null,
  rewards: { balance: 0, totalEarned: 0, completedTaskIds: [], redemptions: [] },
  tasks: [],
  announcements: [],
  students: [],
  plannerView: "day",
  timetable: null,
  page: "dashboard",
  filter: "all",
  signUp: false,
  online: navigator.onLine,
  queueSize: 0,
  coachBusy: false,
  coachResult: null,
  coachError: "",
  studyPlan: null,
  studyPlanError: "",
  studyPlanBusy: false,
  aiReady: false,
  aiStatus: "Built-in study rules",
  aiMessages: [],
  theme: initialTheme,
  resolvedTheme: "light",
  notifications: "Notification" in window && Notification.permission === "granted",
};

applyTheme(state.theme);

let toastTimeout;

function toast(message) {
  document.querySelector(".toast")?.remove();
  const element = document.createElement("div");
  element.className = "toast";
  element.setAttribute("role", "status");
  element.textContent = message;
  document.body.append(element);
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => element.remove(), 3600);
}

function render() {
  if (!state.user) {
    root.innerHTML = renderAuth({
      signUp: state.signUp,
      resolvedTheme: state.resolvedTheme,
      localAuth: state.localAuth,
    });
    return;
  }
  state.queueSize = state.store.getQueue().length;
  const renderers = {
    dashboard: renderDashboard,
    tasks: renderTasks,
    coach: renderCoach,
    rewards: renderRewards,
    mentor: renderMentor,
    planner: renderPlanner,
    settings: renderSettings,
  };
  root.innerHTML = renderers[state.page](state);
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function showError(id, message) {
  const element = document.getElementById(id);
  if (element) element.textContent = message;
}

async function requestBackgroundSync() {
  if (state.localOnly || !("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    if ("sync" in registration) await registration.sync.register("orbit-task-sync");
  } catch (error) {
    console.error("Background sync registration failed:", error);
  }
}

async function syncQueue() {
  if (state.localOnly || !state.token || !state.store || !navigator.onLine) return;
  for (const change of state.store.getQueue()) {
    if (change.type === "delete") await api.deleteTask(state.token, change.taskId);
    else await api.saveTask(state.token, change.task);
    state.store.clearChange(change.changeId);
  }
  state.queueSize = state.store.getQueue().length;
}

async function refreshTasks() {
  if (state.localOnly || !navigator.onLine || !state.token || !state.store) return;
  await syncQueue();
  const tasks = await api.listTasks(state.token);
  const before = JSON.stringify(state.tasks);
  state.tasks = state.store.mergeRemote(tasks);
  try { state.announcements = await api.announcements(state.token); } catch { /* keep the old list */ }
  state.queueSize = state.store.getQueue().length;
  if (JSON.stringify(state.tasks) !== before && !document.activeElement?.closest("form")) {
    state.studyPlan = null;
    state.studyPlanError = "";
    render();
  }
}

async function startSession({ user, token, localOnly = false }) {
  sessionStore.saveSession({ user, token, localOnly });
  state.user = user;
  state.token = token;
  state.localOnly = localOnly;
  state.store = new TaskStore(user.id, !localOnly);
  state.rewardStore = new RewardStore(user.id);
  state.rewards = state.rewardStore.getState();
  state.tasks = state.store.getTasks();
  state.page = "dashboard";
  render();

  if (navigator.onLine && !localOnly) {
    try {
      await refreshTasks();
      state.announcements = await api.announcements(token);
      render();
    } catch (error) {
      state.online = false;
      render();
      toast(error.message);
    }
  }
}

async function handleAuth(form) {
  const values = formValues(form);
  const signUp = state.signUp;
  if (!form.reportValidity()) return;

  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    const result = state.localAuth
      ? signUp ? await globalThis.OrbitLocalAuth.register(values) : await globalThis.OrbitLocalAuth.login(values)
      : signUp ? await api.register(values) : await api.login(values);
    await startSession(result);
  } catch (error) {
    showError("auth-error", error.message);
    submitButton.disabled = false;
  }
}

function oldestUnarchivedCompletedTask(tasks) {
  const completedTasks = tasks.filter((task) => task.completed && !task.archivedFromAll);
  completedTasks.sort((a, b) => {
    const timeOf = (task) => Date.parse(task.completedAt || task.updatedAt || task.createdAt || "");
    const timeA = timeOf(a);
    const timeB = timeOf(b);
    const orderA = Number.isFinite(timeA) ? timeA : Number.MAX_SAFE_INTEGER;
    const orderB = Number.isFinite(timeB) ? timeB : Number.MAX_SAFE_INTEGER;
    return orderA - orderB || String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
  });
  return completedTasks[0] || null;
}

async function handleTaskForm(form) {
  const values = formValues(form);
  if (!form.reportValidity()) return;
  const title = values.title.trim();
  if (title.length < 2) {
    showError("task-error", "Please enter a task name with at least two characters.");
    return;
  }
  if (values.reminderAt && (!validDate(values.reminderAt) || !values.reminderAt.includes("T")
    || new Date(values.reminderAt).getTime() <= Date.now())) {
    showError("task-error", "Choose a valid reminder time in the future.");
    return;
  }
  const taskToArchive = oldestUnarchivedCompletedTask(state.tasks);
  const now = new Date().toISOString();
  const task = {
    id: newId(),
    title,
    course: values.course.trim(),
    dueDate: values.dueDate || "",
    reminderAt: values.reminderAt || "",
    priority: values.priority,
    completed: false,
    completedAt: "",
    archivedFromAll: false,
    createdAt: now,
    updatedAt: now,
  };
  try {
    state.store.upsert(task);
  } catch (error) {
    showError("task-error", `Could not save this task on your device: ${error.message}`);
    return;
  }
  let archiveError = "";
  if (taskToArchive) {
    try {
      state.store.upsert({ ...taskToArchive, archivedFromAll: true, updatedAt: now });
    } catch (error) {
      archiveError = error.message;
    }
  }
  state.tasks = state.store.getTasks();
  state.filter = "all";
  state.studyPlan = null;
  state.studyPlanError = "";
  render();
  const reminderNotice = task.reminderAt && !state.notifications
    ? " Enable notifications in Settings to get a system alert."
    : "";
  const archiveNotice = !taskToArchive
    ? ""
    : archiveError
      ? ` The task was added, but archiving the oldest completed task failed: ${archiveError}`
      : " The oldest completed task is now kept in Completed.";
  toast(`${state.localOnly ? "Saved on this device." : navigator.onLine ? "Task added to your plan." : "Saved on this device. It’ll sync when you’re online."}${archiveNotice}${reminderNotice}`);
  if (navigator.onLine) {
    try {
      await syncQueue();
      await refreshTasks();
    } catch (error) {
      state.online = false;
      render();
      toast(`Task saved on this device; sync failed: ${error.message}`);
    }
  } else {
    requestBackgroundSync();
  }
}

async function loadStudents() {
  try {
    state.students = await api.students(state.token);
    render();
  } catch (error) {
    toast(error.message);
  }
}

async function handleAnnouncement(form) {
  const values = formValues(form);
  try {
    await api.postAnnouncement(state.token, values);
    form.reset();
    state.announcements = await api.announcements(state.token);
    toast("Announcement posted.");
  } catch (error) {
    showError("announcement-error", error.message);
  }
}

async function handleStudyPlan(form) {
  if (!form.reportValidity()) return;
  const values = formValues(form);
  const minutes = Number(values.minutes);
  if (!Number.isInteger(minutes) || minutes < 10 || minutes > 240) {
    showError("study-plan-error", "Choose between 10 and 240 minutes.");
    return;
  }

  state.studyPlanBusy = true;
  state.studyPlanError = "";
  render();
  try {
    const preferences = {
      minutes,
      focus: String(values.focus || "").trim(),
      tasks: state.tasks,
    };
    state.studyPlan = state.localOnly
      ? localStudyPlan(state.tasks, minutes, preferences.focus)
      : await api.studyPlan(state.token, preferences);
  } catch (error) {
    state.studyPlan = null;
    state.studyPlanError = error.message;
  } finally {
    state.studyPlanBusy = false;
    render();
  }
}

function changeTask(id, changes) {
  const current = state.tasks.find((task) => task.id === id);
  if (!current) return;
  const updatedAt = new Date().toISOString();
  const task = {
    ...current,
    ...changes,
    completedAt: changes.completed === true && !current.completed
      ? updatedAt
      : changes.completed === false ? "" : current.completedAt || "",
    archivedFromAll: changes.completed === false ? false : current.archivedFromAll === true,
    updatedAt,
  };
  try {
    state.store.upsert(task);
  } catch (error) {
    toast(`Could not save this change: ${error.message}`);
    return;
  }
  let rewardMessage = "";
  let rewardError = "";
  if (!current.completed && task.completed) {
    try {
      if (!state.rewardStore) throw new Error("Rewards are not available for this account.");
      const result = state.rewardStore.awardTask(task.id, task.priority);
      state.rewards = result.state;
      if (result.awarded) rewardMessage = `Task complete! You earned ${getTaskRewardPoints(task.priority)} Orbit points.`;
    } catch (error) {
      rewardError = `Task completed, but its reward could not be saved: ${error.message}`;
    }
  }
  state.tasks = state.store.getTasks();
  state.studyPlan = null;
  state.studyPlanError = "";
  render();
  if (rewardMessage) toast(rewardMessage);
  if (rewardError) toast(rewardError);
  if (navigator.onLine) {
    syncQueue().catch((error) => {
      state.online = false;
      render();
      toast(`Saved locally; sync failed and will retry: ${error.message}`);
    });
  } else {
    requestBackgroundSync();
  }
}

const uid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`);
const loadList = (name) => { try { return JSON.parse(localStorage.getItem(`orbit.${name}.${state.user.id}`)) || []; } catch { return []; } };
const saveList = (name, list) => localStorage.setItem(`orbit.${name}.${state.user.id}`, JSON.stringify(list));

const TIPS = {
  focus: "Focus tips:\n- Put your phone in another room.\n- Study in the same quiet spot each day.\n- Use 45-minute blocks with short breaks.",
  procrastination: "Beating procrastination:\n- Start with just 5 minutes.\n- Do the hardest task first while you are fresh.\n- Plan tomorrow tonight and pick 3 must-do tasks.",
  general: "Productivity tips:\n- Test yourself instead of rereading.\n- Study at the same time every day.\n- Work backwards from each deadline.",
};

function coachReply(question) {
  const q = question.toLowerCase();
  const today = localDateKey();
  const days = (t) => (t.dueDate ? Math.round((new Date(t.dueDate.slice(0, 10)) - new Date(today)) / 864e5) : 999);
  const weight = { high: 0, medium: 1, low: 2 };
  const open = state.tasks.filter((t) => !t.completed).sort((a, b) => days(a) - days(b) || weight[a.priority] - weight[b.priority]);
  const when = (t) => (!t.dueDate ? "no due date" : days(t) < 0 ? "overdue" : days(t) === 0 ? "due today" : `due in ${days(t)} day${days(t) === 1 ? "" : "s"}`);
  const line = (t) => `- ${t.title}${t.course ? ` (${t.course})` : ""}, ${t.priority} priority, ${when(t)}`;
  const list = (items, n = 6) => items.slice(0, n).map(line).join("\n") + (items.length > n ? `\n...and ${items.length - n} more.` : "");
  const first = (state.user.name || "there").split(" ")[0];
  const late = open.filter((t) => days(t) < 0);

  if (/^(hi|hello|hey)\b/.test(q)) return `Hi ${first}! Ask me what is overdue, what to study today, how you are doing, or for study tips.`;
  if (/overdue|late|missed|behind/.test(q)) return late.length ? `You have ${late.length} overdue task${late.length === 1 ? "" : "s"}:\n${list(late)}\nStart with the first one.` : "You have no overdue tasks. Great work.";
  if (/tomorrow/.test(q)) { const d = open.filter((t) => days(t) === 1); return d.length ? `Due tomorrow:\n${list(d)}` : "Nothing is due tomorrow."; }
  if (/study today|what should|today/.test(q)) {
    const focus = open.filter((t) => days(t) <= 0).slice(0, 3);
    const pick = focus.length ? focus : open.slice(0, 3);
    return pick.length ? `Your focus list:\n${list(pick)}` : "You have no open tasks. Enjoy the break.";
  }
  if (/week|upcoming|soon|deadline/.test(q)) { const d = open.filter((t) => days(t) >= 0 && days(t) <= 7); return d.length ? `Due in the next 7 days:\n${list(d, 8)}` : "Nothing is due in the next 7 days."; }
  if (/high priority|urgent|important/.test(q)) { const h = open.filter((t) => t.priority === "high"); return h.length ? `High priority tasks:\n${list(h)}` : "You have no open high priority tasks."; }
  if (/first|which task|next|priorit/.test(q)) return open.length ? `Start with "${open[0].title}" (${open[0].priority} priority, ${when(open[0])}).${open[1] ? ` Then do "${open[1].title}".` : ""}` : "You have no open tasks.";
  if (/progress|how am i|done|completed|summary|status/.test(q)) {
    const total = state.tasks.length, done = total - open.length;
    return total ? `You have ${total} task${total === 1 ? "" : "s"}: ${done} completed (${Math.round((done / total) * 100)}%), ${open.length} open and ${late.length} overdue.${open[0] ? `\nNext up: ${open[0].title}.` : ""}` : "You have no tasks yet. Add one in Tasks.";
  }
  if (/exam|test|quiz/.test(q)) {
    const exams = loadList("exams").filter((x) => x.date >= today).sort((a, b) => a.date.localeCompare(b.date));
    return exams.length ? `Upcoming exams:\n${exams.slice(0, 4).map((x) => `- ${x.subject} on ${x.date} at ${clock(x.time)}`).join("\n")}\nWork backwards from the date and schedule revision.` : "No exams saved. Add one in the Study planner to get reminders.";
  }
  if (/timetable|schedule|plan/.test(q)) return "Open the Study planner to add sessions, see your day or week, and build a timetable from your study hours and subjects.";
  if (/announce|mentor/.test(q)) return state.announcements.length ? `Latest announcement: ${state.announcements[0].title}. ${state.announcements[0].message}` : "There are no announcements right now.";
  if (/procrastinat|motivat|lazy/.test(q)) return TIPS.procrastination;
  if (/focus|concentrat|distract/.test(q)) return TIPS.focus;
  if (/tip|productiv|improve|advice/.test(q)) return TIPS.general;
  const course = [...new Set(state.tasks.map((t) => t.course).filter(Boolean))].find((c) => q.includes(c.toLowerCase()));
  if (course) { const items = open.filter((t) => t.course === course); return items.length ? `${course}: ${items.length} open.\n${list(items)}` : `Everything in ${course} is done.`; }
  return "I can answer questions about your tasks and exams: what is overdue or due this week, what to start with, your progress, a course, or study tips.";
}

function askCoach(question) {
  state.aiMessages.push({ role: "user", content: question }, { role: "assistant", content: coachReply(question) });
  render();
}

function handleCoach(form) {
  const question = String(formValues(form).question || "").trim();
  if (question) askCoach(question);
}

function handleSession(form) {
  const v = formValues(form);
  const subject = String(v.subject || "").trim(), mins = Number(v.mins);
  if (!subject || !v.start || !(mins >= 15 && mins <= 240)) return showError("session-error", "Enter a subject, a start time and 15 to 240 minutes.");
  saveList("sessions", [...loadList("sessions"), { id: uid(), subject, day: Number(v.day), start: v.start, mins }]);
  render(); toast("Study session added.");
}

function handleExam(form) {
  const v = formValues(form);
  const subject = String(v.subject || "").trim();
  if (!subject || !validDate(v.date || "")) return showError("exam-error", "Enter the exam subject and a valid date.");
  saveList("exams", [...loadList("exams"), { id: uid(), subject, date: v.date, time: v.time || "09:00", lead: Number(v.lead), notified: false }]);
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
  render(); toast("Exam reminder added.");
}

function handleGenerator(form) {
  const v = formValues(form);
  const hours = Number(v.hours), brk = Number(v.brk);
  const subjects = String(v.subjects || "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const [name, date] = s.split(":").map((x) => x.trim());
    const left = date && validDate(date) ? Math.max(1, Math.ceil((new Date(date) - new Date()) / 864e5)) : 14;
    return { name, weight: 1 / left, count: 0 };
  });
  if (!subjects.length || !(hours > 0) || !(brk >= 0)) return showError("generator-error", "Enter study hours and at least one subject.");
  const length = 45, sessions = Math.max(1, Math.floor((hours * 60) / (length + brk)));
  const total = subjects.reduce((sum, s) => sum + s.weight, 0);
  const pad = (n) => String(n).padStart(2, "0");
  const hm = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
  const rows = [];
  let start = 16 * 60;
  for (let k = 0; k < sessions; k++) {
    let best = subjects[0], score = -Infinity;
    subjects.forEach((s) => { const need = (s.weight / total) * (k + 1) - s.count; if (need > score) { score = need; best = s; } });
    best.count++;
    rows.push({ time: `${hm(start)} to ${hm(start + length)}`, subject: best.name, brk });
    start += length + brk;
  }
  state.timetable = rows;
  render();
}

function announceExams() {
  if (!state.user) return;
  const exams = loadList("exams"), now = new Date();
  let changed = false;
  for (const x of exams) {
    const at = new Date(`${x.date}T${x.time}`);
    if (x.notified || at - x.lead * 864e5 > now) continue;
    x.notified = true; changed = true;
    if (at > now) {
      const message = `Exam reminder: ${x.subject} on ${x.date} at ${clock(x.time)}.`;
      toast(message);
      if (state.notifications) { try { new Notification("Orbit", { body: message, icon: "icon.svg" }); } catch { /* ignore */ } }
    }
  }
  if (changed) { saveList("exams", exams); if (state.page === "planner") render(); }
}

root.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const { action, page, id, filter } = target.dataset;

  if (action === "toggle-auth") {
    state.signUp = !state.signUp;
    render();
  } else if (action === "toggle-auth-mode") {
    state.localAuth = !state.localAuth;
    render();
  } else if (action === "ask") {
    askCoach(target.dataset.q);
  } else if (action === "continue-local") {
    try {
      let user = sessionStore.getLocalUser();
      if (!user || typeof user.id !== "string") {
        user = { id: `local-${newId()}`, name: "Local student", email: "This device", role: "student" };
        sessionStore.saveLocalUser(user);
      }
      await startSession({ user, token: `local-${user.id}`, localOnly: true });
    } catch (error) {
      toast(`Could not start device-only mode: ${error.message}`);
    }
  } else if (action === "planner-view") {
    state.plannerView = target.dataset.view;
    render();
  } else if (action === "delete-session" || action === "delete-exam") {
    const name = action === "delete-session" ? "sessions" : "exams";
    saveList(name, loadList(name).filter((item) => item.id !== id));
    render();
  } else if (action === "test-reminder") {
    toast("Test reminder: Orbit reminders will look like this.");
    if (state.notifications) { try { new Notification("Orbit", { body: "This is a test reminder.", icon: "icon.svg" }); } catch { /* ignore */ } }
  } else if (action === "finish-onboarding") {
    localStorage.setItem(`orbit.onboarded.${state.user.id}`, "1");
    render();
  } else if (action === "navigate") {
    state.page = page;
    render();
    if (page === "mentor") loadStudents();
  } else if (action === "filter") {
    state.filter = filter;
    render();
  } else if (action === "redeem-reward") {
    const reward = REDEEMABLE_REWARDS.find((item) => item.id === target.dataset.rewardId);
    if (!reward) {
      toast("That reward is not available.");
      return;
    }
    if (state.rewards.balance < reward.points) {
      toast("Complete more tasks to earn enough points for this reward.");
      return;
    }
    if (!window.confirm(`Redeem ${reward.points} points for “${reward.title}”?`)) return;
    try {
      if (!state.rewardStore) throw new Error("Rewards are not available for this account.");
      state.rewards = state.rewardStore.redeem(reward);
      render();
      toast(`${reward.title} redeemed. Enjoy your reward!`);
    } catch (error) {
      toast(`Could not redeem reward: ${error.message}`);
    }
  } else if (action === "focus-task") {
    document.querySelector("#task-title")?.focus();
    document.querySelector("#task-form-container")?.scrollIntoView({ behavior: "smooth", block: "center" });
  } else if (action === "toggle-task") {
    changeTask(id, { completed: target.checked });
  } else if (action === "delete-task") {
    if (window.confirm("Delete this task?")) {
      try {
        state.store.remove(id);
      } catch (error) {
        toast(`Could not delete this task locally: ${error.message}`);
        return;
      }
      state.tasks = state.store.getTasks();
      state.studyPlan = null;
      state.studyPlanError = "";
      render();
      if (navigator.onLine) {
        syncQueue().catch((error) => {
          state.online = false;
          render();
          toast(`Deletion saved locally; sync failed: ${error.message}`);
        });
      } else {
        requestBackgroundSync();
      }
    }
  } else if (action === "logout") {
    state.localAuth = location.protocol === "file:" || state.localOnly;
    sessionStore.clearSession();
    state.user = null;
    state.token = null;
    state.localOnly = false;
    state.store = null;
    state.rewardStore = null;
    state.rewards = { balance: 0, totalEarned: 0, completedTaskIds: [], redemptions: [] };
    state.tasks = [];
    render();
  } else if (action === "toggle-theme") {
    const nextTheme = state.resolvedTheme === "dark" ? "light" : "dark";
    state.theme = nextTheme;
    localStorage.setItem(THEME_KEY, nextTheme);
    applyTheme(nextTheme);
    render();
  } else if (action === "set-theme") {
    const nextTheme = target.dataset.theme;
    if (!["light", "dark", "system"].includes(nextTheme)) return;
    state.theme = nextTheme;
    localStorage.setItem(THEME_KEY, nextTheme);
    applyTheme(nextTheme);
    render();
    toast(`Appearance set to ${nextTheme}.`);
  } else if (action === "notifications") {
    if (!("Notification" in window)) {
      toast("This browser does not support notifications.");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      state.notifications = permission === "granted";
      render();
      toast(state.notifications ? "Reminders are enabled on this device." : "Notification permission was not granted.");
      announceDueTasks();
      announceTaskReminders();
    } catch (error) {
      toast(`Could not enable reminders: ${error.message}`);
    }
  }
});

root.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.id === "auth-form") handleAuth(event.target);
  if (event.target.id === "task-form") handleTaskForm(event.target);
  if (event.target.id === "study-plan-form") handleStudyPlan(event.target);
  if (event.target.id === "chat-form") handleCoach(event.target);
  if (event.target.id === "session-form") handleSession(event.target);
  if (event.target.id === "exam-form") handleExam(event.target);
  if (event.target.id === "generator-form") handleGenerator(event.target);
  if (event.target.id === "announcement-form") handleAnnouncement(event.target);
});

root.addEventListener("change", (event) => {
  if (event.target.name === "role") {
    const inviteField = document.querySelector("#invite-field");
    if (inviteField) inviteField.hidden = event.target.value !== "mentor";
    const code = document.querySelector("#inviteCode");
    if (code) code.required = false;
  } else if (event.target.matches("[data-task-field]")) {
    const { id, taskField } = event.target.dataset;
    const value = event.target.value;
    if (!["dueDate", "reminderAt"].includes(taskField)) return;
    if (taskField === "reminderAt" && value
      && (!validDate(value) || !value.includes("T") || new Date(value).getTime() <= Date.now())) {
      toast("Choose a valid reminder time in the future.");
      render();
      return;
    }
    changeTask(id, { [taskField]: value });
    if (taskField === "reminderAt") {
      toast(value && !state.notifications
        ? "Reminder saved. Enable notifications in Settings for a system alert."
        : value ? "Reminder saved." : "Reminder removed.");
    } else {
      toast("Finish-by time saved.");
    }
  }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type === "SYNC_REQUESTED") {
      refreshTasks().catch(() => {
        state.online = false;
        render();
      });
    }
  });
}

function announceDueTasks() {
  if (!state.notifications || !state.user) return;
  const today = localDateKey();
  const dueToday = state.tasks.filter((task) => !task.completed && !task.reminderAt && task.dueDate?.slice(0, 10) === today);
  const reminderKey = `orbit.reminder.${state.user.id}.${today}`;
  if (!dueToday.length || localStorage.getItem(reminderKey)) return;
  new Notification("A little Orbit reminder", {
    body: `${dueToday.length} task${dueToday.length === 1 ? "" : "s"} due today. Pick one small next step.`,
    icon: "icon.svg",
  });
  localStorage.setItem(reminderKey, "sent");
}

function announceTaskReminders() {
  if (!state.user) return;
  const now = Date.now();
  for (const task of state.tasks) {
    if (task.completed || !task.reminderAt) continue;
    const reminderTime = new Date(task.reminderAt).getTime();
    if (!Number.isFinite(reminderTime) || reminderTime > now) continue;
    const reminderKey = `orbit.task-reminder.${state.user.id}.${task.id}.${task.reminderAt}`;
    if (localStorage.getItem(reminderKey)) continue;
    if (state.notifications) {
      try {
        new Notification(`Task reminder: ${task.title}`, {
          body: "It’s time to work on this task.",
          icon: "icon.svg",
        });
      } catch (error) {
        console.error("Could not show task reminder:", error);
        toast(`Could not show reminder for "${task.title}": ${error.message}`);
      }
    } else {
      toast(`Reminder: ${task.title}`);
    }
    localStorage.setItem(reminderKey, "sent");
  }
}

window.addEventListener("online", async () => {
  state.online = true;
  render();
  if (state.localOnly) return;
  try {
    await refreshTasks();
    toast("You’re back online. Your plan is up to date.");
  } catch {
    state.online = false;
    render();
    toast("Could not sync yet. Your changes are still saved here.");
  }
});

window.addEventListener("offline", () => {
  state.online = false;
  render();
});

systemDark.addEventListener?.("change", () => {
  if (state.theme === "system") {
    applyTheme("system");
    render();
  }
});

setInterval(() => {
  if (state.user && navigator.onLine) {
    refreshTasks().catch(() => {
      state.online = false;
      render();
    });
  }
}, 60_000);
setInterval(announceDueTasks, 60 * 60 * 1000);
setInterval(announceTaskReminders, 30 * 1000);
setInterval(announceExams, 30 * 1000);

async function boot() {
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch((error) => console.error("Service worker registration failed:", error));
  }
  const user = sessionStore.getUser();
  const token = sessionStore.getToken();
  const localOnly = sessionStore.isLocalOnly();
  if (!user || !token) {
    render();
    return;
  }
  state.user = user;
  state.token = token;
  state.localOnly = localOnly;
  state.store = new TaskStore(user.id, !localOnly);
  state.rewardStore = new RewardStore(user.id);
  state.rewards = state.rewardStore.getState();
  state.tasks = state.store.getTasks();
  render();
  if (navigator.onLine && !localOnly) {
    try {
      const session = await api.me(token);
      state.user = session.user;
      sessionStore.saveSession({ user: session.user, token });
      await refreshTasks();
      state.announcements = await api.announcements(token);
      render();
    } catch (error) {
      if (!error.message.includes("could not be reached")) {
        sessionStore.clearSession();
        state.user = null;
        state.token = null;
        state.store = null;
        render();
        toast(error.message);
      } else {
        state.online = false;
        render();
      }
    }
  }
  announceDueTasks();
  announceTaskReminders();
  announceExams();
}

boot();


})();
})();
