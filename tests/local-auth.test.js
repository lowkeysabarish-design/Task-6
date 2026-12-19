"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { createLocalAuth } = require("../local-auth");

function createStorage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) || null,
    setItem: (key, value) => entries.set(key, value),
  };
}

test("device accounts normalize email and store only a salted password hash", async () => {
  const storage = createStorage();
  const auth = createLocalAuth({ storage, cryptoProvider: webcrypto, TextEncoderClass: TextEncoder });
  const registered = await auth.register({
    name: "Orbit Student",
    email: "  STUDENT@example.test ",
    password: "a-strong-test-password",
  });
  const saved = JSON.parse(storage.getItem("orbit.localAccounts"))[0];

  assert.equal(registered.user.email, "student@example.test");
  assert.equal(registered.localOnly, true);
  assert.equal(saved.salt.length, 32);
  assert.notEqual(saved.passwordHash, "a-strong-test-password");
  assert.equal(JSON.stringify(saved).includes("a-strong-test-password"), false);

  const loggedIn = await auth.login({
    email: "STUDENT@example.test",
    password: "a-strong-test-password",
  });
  assert.equal(loggedIn.user.id, registered.user.id);
  assert.equal(loggedIn.localOnly, true);
});

test("device accounts reject duplicate registrations and invalid passwords", async () => {
  const auth = createLocalAuth({
    storage: createStorage(),
    cryptoProvider: webcrypto,
    TextEncoderClass: TextEncoder,
  });
  const details = {
    name: "Orbit Student",
    email: "student@example.test",
    password: "a-strong-test-password",
  };
  await auth.register(details);
  await assert.rejects(auth.register(details), /already exists on this device/);
  await assert.rejects(auth.login({ ...details, password: "incorrect-password" }), /incorrect/);
  await assert.rejects(auth.register({ ...details, password: "short" }), /between 10 and 256/);
});

test("device account login reports corrupted stored records", async () => {
  const storage = createStorage();
  storage.setItem("orbit.localAccounts", "not-json");
  const auth = createLocalAuth({ storage, cryptoProvider: webcrypto, TextEncoderClass: TextEncoder });
  await assert.rejects(auth.login({ email: "student@example.test", password: "some-password" }), /could not be read/);
});
