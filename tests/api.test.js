"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("os");
const path = require("path");

process.env.DATA_FILE = path.join(os.tmpdir(), `orbit-test-${Date.now()}.json`);
process.env.MENTOR_INVITE_CODE = "let-me-in";
const { api } = require("../server-api");

const student = (n) => ({ name: `Student ${n}`, email: `s${n}@test.com`, password: "longpassword1" });
const task = (id) => ({ id, title: "Read chapter 1", dueDate: "2026-12-30", priority: "medium" });
const rejects = (promise, message) => assert.rejects(promise, (e) => message.test(e.message));

test("registration validates input", async () => {
  await rejects(api.register({ ...student(1), password: "short" }), /Password/);
  await rejects(api.register({ ...student(1), email: "nope" }), /valid email/);
  const { token } = await api.register(student(1));
  assert.ok(token);
  await rejects(api.register(student(1)), /already exists/);
});

test("login accepts the right password only", async () => {
  await api.register(student(2));
  const ok = await api.login({ email: "s2@test.com", password: "longpassword1" });
  assert.equal(ok.user.role, "student");
  await rejects(api.login({ email: "s2@test.com", password: "wrongpassword" }), /incorrect/);
});

test("mentor sign-up needs the invitation code", async () => {
  const mentor = { name: "Mentor", email: "m@test.com", password: "longpassword1", role: "mentor" };
  await rejects(api.register(mentor), /invitation/);
  const result = await api.register({ ...mentor, inviteCode: "let-me-in" });
  assert.equal(result.user.role, "mentor");
});

test("mentor sign-up is open when no invitation code is configured", async () => {
  delete process.env.MENTOR_INVITE_CODE;
  const result = await api.register({ name: "Open Mentor", email: "open@test.com", password: "longpassword1", role: "mentor" });
  assert.equal(result.user.role, "mentor");
  process.env.MENTOR_INVITE_CODE = "let-me-in";
});

test("tasks are validated and private to their owner", async () => {
  const a = await api.register(student(3));
  const b = await api.register(student(4));
  await rejects(Promise.resolve().then(() => api.saveTask(a.token, { ...task("t1"), title: "x" })), /Task name/);
  await rejects(Promise.resolve().then(() => api.saveTask(a.token, { ...task("t1"), dueDate: "2026-02-30" })), /due date/);
  api.saveTask(a.token, task("t1"));
  assert.equal(api.listTasks(a.token).length, 1);
  assert.equal(api.listTasks(b.token).length, 0);
});

test("only mentors can see students and post announcements", async () => {
  const s = await api.register(student(5));
  const m = await api.login({ email: "m@test.com", password: "longpassword1" });
  assert.throws(() => api.students(s.token), /Mentor access/);
  assert.throws(() => api.postAnnouncement(s.token, { title: "Hi", message: "Hello" }), /Mentor access/);
  api.postAnnouncement(m.token, { title: "Quiz Friday", message: "Bring notes." });
  assert.equal(api.announcements(s.token)[0].title, "Quiz Friday");
  assert.ok(api.students(m.token).some((x) => x.email === "s3@test.com" && x.total === 1));
});

test("requests without a valid token are rejected", () => {
  assert.throws(() => api.listTasks("bad.token"), /sign in/);
});
