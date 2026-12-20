#!/usr/bin/env node
// Zero-dependency build: injects the committed data cache into src/index.html
// and copies static assets into _site/. No live fetches, no npm install needed,
// so the Cloudflare Pages build command is just `node build.mjs`.

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = join(ROOT, "_site");
const DATA = join(ROOT, "_data", "cached", "hub.json");

if (!existsSync(DATA)) {
  console.error(`missing ${DATA}; run \`npm run sync-data\` first`);
  process.exit(1);
}

// Escape "</" so the JSON can't close the inline <script> early.
const data = readFileSync(DATA, "utf8").trim().replace(/<\//g, "<\\/");
const html = readFileSync(join(ROOT, "src", "index.html"), "utf8");
if (!html.includes("__HUB_DATA__")) throw new Error("src/index.html is missing the __HUB_DATA__ placeholder");

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "index.html"), html.replace("__HUB_DATA__", data));
cpSync(join(ROOT, "images"), join(OUT, "images"), { recursive: true });
// Sold Punks live sales feed at /sales: fully client-side, copied as-is.
cpSync(join(ROOT, "src", "sales"), join(OUT, "sales"), { recursive: true });
// Paired Punks uses a committed ownership snapshot, injected with the page so
// the grid, count and timestamp always come from the same deployment.
const pairsData = readFileSync(join(ROOT, "_data", "cached", "pairs.json"), "utf8").trim();
const { pairs, syncedAt } = JSON.parse(pairsData);
const pairsDate = new Date(syncedAt * 1000).toLocaleString("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  hour12: false, timeZone: "UTC", timeZoneName: "short",
});
const pairsHtml = readFileSync(join(ROOT, "src", "pairs", "index.html"), "utf8")
  .replace("__PAIRS_DATA__", () => pairsData.replace(/<\//g, "<\\/"))
  .replace("__PAIRS_COUNT__", pairs.length.toLocaleString("en-US"))
  .replace("__PAIRS_WALLETS__", new Set(pairs.map((p) => p.wallet.toLowerCase())).size.toLocaleString("en-US"))
  .replace("__PAIRS_DATE__", pairsDate);
cpSync(join(ROOT, "src", "pairs"), join(OUT, "pairs"), { recursive: true });
writeFileSync(join(OUT, "pairs", "index.html"), pairsHtml);
for (const f of ["favicon.svg", "favicon.ico", "favicon-32.png", "favicon-16.png", "apple-touch-icon.png", "icon-512.png"]) {
  cpSync(join(ROOT, f), join(OUT, f));
}
console.log(`built ${join(OUT, "index.html")}`);
