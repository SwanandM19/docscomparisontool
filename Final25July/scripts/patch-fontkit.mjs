/**
 * Fixes a crash in fontkit (used by @react-pdf/renderer) that stopped PDF
 * downloads of Devanagari text: "Cannot read properties of null (reading
 * 'xCoordinate')". Fonts may leave a mark attachment point empty; the lookup
 * should then simply not apply.
 *
 * Runs after every `npm install` (see "postinstall" in package.json) and is
 * safe to run repeatedly.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILES = ["module.mjs", "main.cjs", "browser-module.mjs", "browser.cjs"];
const GUARD = "if (!baseAnchor) return false;";

let patched = 0;
for (const name of FILES) {
  const path = fileURLToPath(new URL(`../node_modules/fontkit/dist/${name}`, import.meta.url));
  if (!existsSync(path)) continue;

  const text = readFileSync(path, "utf8");
  if (!text.includes(GUARD)) {
    const next = text.replace(
      /^([ \t]*)(this\.applyAnchor\(markRecord, baseAnchor, \w+\);)/gm,
      (_match, indent, call) => `${indent}${GUARD}\n${indent}${call}`
    );
    if (next === text) {
      console.warn(`[patch-fontkit] ${name}: expected code not found. Test PDF downloads in Marathi.`);
      continue;
    }
    writeFileSync(path, next);
  }
  patched++;
}
console.log(`[patch-fontkit] ${patched} fontkit file(s) patched.`);
