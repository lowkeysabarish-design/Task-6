"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const styles = fs.readFileSync(path.join(root, "styles.css"), "utf8");
let localAuth = fs.readFileSync(path.join(root, "local-auth.js"), "utf8");
let script = fs.readFileSync(path.join(root, "app.js"), "utf8");
const icon = fs.readFileSync(path.join(root, "icon.svg"), "utf8");
const iconUri = `data:image/svg+xml,${encodeURIComponent(icon)}`;

if (/<\/style/i.test(styles) || /<\/script/i.test(localAuth) || /<\/script/i.test(script)) {
  throw new Error("Cannot safely inline a closing style or script tag.");
}

script = script.replaceAll('"icon.svg"', JSON.stringify(iconUri));

const replacements = [
  [/\s*<link rel="manifest" href="manifest\.webmanifest">\r?\n/, ""],
  [/\s*<link rel="icon" href="icon\.svg" type="image\/svg\+xml">\r?\n/, ""],
  [/<link rel="stylesheet" href="styles\.css">/, `<style>\n${styles}\n</style>`],
  [/<script src="local-auth\.js" defer><\/script>/, `<script>\n${localAuth}\n</script>`],
  [/<script src="app\.js" defer><\/script>/, `<script>\n${script}\n</script>`],
];

for (const [pattern, replacement] of replacements) {
  if (html.match(pattern)?.length !== 1) {
    throw new Error(`Expected exactly one HTML element matching ${pattern}.`);
  }
  html = html.replace(pattern, replacement);
}

const outputPath = path.join(root, "orbit-offline.html");
fs.writeFileSync(outputPath, html);
console.log(`Created ${outputPath}`);
