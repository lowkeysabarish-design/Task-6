"use strict";

(function exposeLocalAuth(root) {
  const ACCOUNTS_KEY = "orbit.localAccounts";
  const PASSWORD_ITERATIONS = 100_000;

  function createLocalAuth({ storage, cryptoProvider, TextEncoderClass } = {}) {
    storage = storage || root.localStorage;
    cryptoProvider = cryptoProvider || root.crypto;
    TextEncoderClass = TextEncoderClass || root.TextEncoder;

    function secureRandomHex(byteCount) {
      if (!cryptoProvider?.getRandomValues) {
        throw new Error("Secure password storage is unavailable in this browser.");
      }
      const bytes = cryptoProvider.getRandomValues(new Uint8Array(byteCount));
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    }

    function readAccounts() {
      const saved = storage.getItem(ACCOUNTS_KEY);
      if (!saved) return [];
      let accounts;
      try {
        accounts = JSON.parse(saved);
      } catch {
        throw new Error("Device accounts could not be read.");
      }
      if (!Array.isArray(accounts)) throw new Error("Device accounts could not be read.");
      return accounts;
    }

    async function passwordHash(password, salt) {
      if (!cryptoProvider?.subtle || !TextEncoderClass) {
        throw new Error("Secure password storage is unavailable in this browser.");
      }
      const encoder = new TextEncoderClass();
      const key = await cryptoProvider.subtle.importKey(
        "raw",
        encoder.encode(password),
        "PBKDF2",
        false,
        ["deriveBits"]
      );
      const bits = await cryptoProvider.subtle.deriveBits({
        name: "PBKDF2",
        salt: encoder.encode(salt),
        iterations: PASSWORD_ITERATIONS,
        hash: "SHA-256",
      }, key, 256);
      return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, "0")).join("");
    }

    function sameHash(left, right) {
      if (left.length !== right.length) return false;
      let difference = 0;
      for (let index = 0; index < left.length; index += 1) {
        difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
      }
      return difference === 0;
    }

    async function register(details) {
      const name = String(details?.name || "").trim();
      const email = String(details?.email || "").trim().toLowerCase();
      const password = details?.password || "";
      if (!name || name.length > 70) throw new Error("Enter a name between 1 and 70 characters.");
      if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        throw new Error("Enter a valid email address.");
      }
      if (typeof password !== "string" || password.length < 10 || password.length > 256) {
        throw new Error("Password must be between 10 and 256 characters.");
      }

      const accounts = readAccounts();
      if (accounts.some((account) => account?.user?.email === email)) {
        throw new Error("An account with that email already exists on this device.");
      }

      const salt = secureRandomHex(16);
      const id = typeof cryptoProvider?.randomUUID === "function"
        ? cryptoProvider.randomUUID()
        : secureRandomHex(16);
      const user = { id: `local-${id}`, email, name, role: "student" };
      const record = { user, salt, passwordHash: await passwordHash(password, salt) };
      try {
        storage.setItem(ACCOUNTS_KEY, JSON.stringify([...accounts, record]));
      } catch (error) {
        throw new Error(`Could not save this account on your device: ${error.message}`);
      }
      return { user, token: `local-${user.id}`, localOnly: true };
    }

    async function login(details) {
      const email = String(details?.email || "").trim().toLowerCase();
      const password = details?.password || "";
      if (typeof password !== "string" || !email || password.length > 256) {
        throw new Error("Enter your email and password.");
      }
      const account = readAccounts().find((item) => item?.user?.email === email);
      if (!account || typeof account.salt !== "string" || typeof account.passwordHash !== "string"
        || !account.user || typeof account.user.id !== "string"
        || !sameHash(await passwordHash(password, account.salt), account.passwordHash)) {
        throw new Error("Email or password is incorrect.");
      }
      return { user: account.user, token: `local-${account.user.id}`, localOnly: true };
    }

    return { register, login };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { createLocalAuth };
  }
  if (root.document) root.OrbitLocalAuth = createLocalAuth();
})(globalThis);
