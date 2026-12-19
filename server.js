"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { api: dataApi } = require("./server-api");

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const MAX_BODY_BYTES = 64 * 1024;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};

function sendNotFound(response) {
  response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Not found.");
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    request.on("data", (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        reject(httpError(413, "The question and context are too large."));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (tooLarge) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(httpError(400, "The request body must be valid JSON."));
      }
    });
    request.on("error", (error) => {
      if (!tooLarge) reject(error);
    });
  });
}

const PUBLIC_FILES = new Set(["/index.html", "/styles.css", "/app.js", "/local-auth.js", "/sw.js", "/icon.svg", "/manifest.webmanifest"]);

async function handleDataApi(request, response, pathname) {
  const token = String(request.headers.authorization || "").replace(/^Bearer /, "");
  const method = request.method;
  const body = method === "POST" ? await readJsonBody(request) : {};
  const taskId = /^\/api\/tasks\/([^/]+)$/.exec(pathname)?.[1];
  let result;
  if (method === "POST" && pathname === "/api/register") result = await dataApi.register(body);
  else if (method === "POST" && pathname === "/api/login") result = await dataApi.login(body);
  else if (method === "GET" && pathname === "/api/me") result = dataApi.me(token);
  else if (method === "GET" && pathname === "/api/tasks") result = dataApi.listTasks(token);
  else if (method === "POST" && pathname === "/api/tasks") result = dataApi.saveTask(token, body);
  else if (method === "DELETE" && taskId) result = dataApi.deleteTask(token, decodeURIComponent(taskId));
  else if (method === "GET" && pathname === "/api/announcements") result = dataApi.announcements(token);
  else if (method === "POST" && pathname === "/api/announcements") result = dataApi.postAnnouncement(token, body);
  else if (method === "GET" && pathname === "/api/students") result = dataApi.students(token);
  else if (method === "POST" && pathname === "/api/study-plan") result = dataApi.studyPlan(token, body);
  else return sendJson(response, 404, { error: "API route not found." });
  sendJson(response, 200, result);
}

function serveStatic(request, response) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname);
  } catch {
    sendNotFound(response);
    return;
  }
  if (pathname === "/") pathname = "/index.html";

  if (!PUBLIC_FILES.has(pathname)) {
    sendNotFound(response);
    return;
  }
  const filePath = path.resolve(ROOT, `.${pathname}`);
  const relativePath = path.relative(ROOT, filePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Forbidden.");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendNotFound(response);
      return;
    }
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    response.end(content);
  });
}

const server = http.createServer((request, response) => {
  let pathname;
  try {
    pathname = new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname;
  } catch {
    sendNotFound(response);
    return;
  }

  if (pathname.startsWith("/api/")) {
    handleDataApi(request, response, pathname).catch((error) => {
      if (response.headersSent) return;
      const status = Number.isInteger(error.status) ? error.status : Number.isInteger(error.statusCode) ? error.statusCode : 500;
      if (status === 500) console.error("API error:", error.message);
      sendJson(response, status, { error: status === 500 ? "Something went wrong on the server." : error.message });
    });
    return;
  }
  if (pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "API route not found." });
    return;
  }
  serveStatic(request, response);
});
server.listen(PORT, HOST, () => {
  if (!process.env.MENTOR_INVITE_CODE) console.warn("Warning: MENTOR_INVITE_CODE is not set, so anyone can sign up as a mentor. Set it before sharing this app publicly.");
  console.log(`Orbit is running at http://${HOST}:${PORT}`);
});
