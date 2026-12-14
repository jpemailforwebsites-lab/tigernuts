import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";

const sha = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
const SW = "../../../public/sw.js";
const SW_SHA = "84bcf9854edde10eb7e79d9cb6d2533451b75622624a332369b8cda03ddef591";
const PRECACHE = "../../../scripts/write-shell-precache.mjs";
const PRECACHE_SHA = "4b5281c9f8e1e1f4b44bbe05c0917646b67a538d56ca32df1758d734d1b74c23";
const LOCKS: Record<string, string> = {
  "../../styles.css": "2788000d03e9105c493cc07b30a42b0757a56e4243307eec18f3058613ca3b08",
  "../../styles.shipped.css": "986b58fc80faab79317c3166650464d4e7394da2b0ba4b6c9d81adf4c28e861f",
  "../../restore-apply.css": "8b156684fa0a19768c39a6290a51f65fb37577b21538215ac0ae05a868b509b0",
  "../../restore-data.css": "51a2f930e238e42a7d6e62b1da0a4b5df5739b7812cc0bd1cf61ed113910f402",
  "../../restore-stock.css": "c61245172211a9a5dd2934786a95272922cdc6fe32b916bb9fec6628f0f452b3",
  "../../restore-scroll.css": "bdceddc1dc8b2a99a42e2d7b67bd00a901285a91b95f55d604ebce60cebd2578",
  "../../restore-soil.css": "d7aefbe7f0eabb210865509dda5c6f7bdadcc4c14291900cc542a725a52d9379",
  "../../restore-data-shared.css": "3782f7440b28d90a72199214f557e39afac212243b623aea6d28dbbe5769c919",
  "../../restore-sheets.css": "da89047dc0ea3aed020b83bc0c10897763c6c335432c26b8547fe743a8cc1f93",
  "../../s9-soil-style.css": "003e4119f0146a74724ba02447461d4ebf45480bac1bd80f46f40d997fb71ef9",
  "../../s10-soil-tap.css": "f368b946f19ecb180168de142cbd3926a4cf00c845071725995b614cfd9c2cf6",
  "../../restore-proc.css": "90942dcfe6086ad20bc17a5ef3f7d1d6992d2e83b0fede30a856d4de9d20b9d8",
};

const navBlock = () => {
  const src = readFileSync(new URL(SW, import.meta.url), "utf8");
  const start = src.indexOf('if (request.mode === "navigate") {');
  assert.ok(start > 0, "navigate branch");
  const end = src.indexOf("if (!assetRequest(request, path)) return;", start);
  assert.ok(end > start, "end of navigate branch");
  return src.slice(start, end);
};

test("sw.js and write-shell-precache.mjs are the attached files byte for byte", () => {
  assert.equal(sha(SW), SW_SHA);
  assert.equal(sha(PRECACHE), PRECACHE_SHA);
});

test("page loads are network first with no 3s cutoff and use the saved shell only on failure", () => {
  const nav = navBlock();
  assert.equal(/network\(request\.url,\s*3000\)/.test(nav), false, "no 3000ms abort");
  assert.match(nav, /network\(request\.url,\s*30000\)/);
  assert.match(nav, /event\.waitUntil\(freshP\.catch\(/);
  assert.match(nav, /event\.respondWith\(freshP\.catch\(async \(\) => \{[\s\S]*cachedShell\(/);
  assert.equal(nav.split("cachedShell(").length - 1, 1, "cachedShell only in the failure path");
  assert.match(nav, /putBody\(cache, "\/", type, buf\)/);
  const src = readFileSync(new URL(SW, import.meta.url), "utf8");
  for (const s of ['const CACHE = "fieldview-shell-dev";', "const PRECACHE = { routes: [], assets: [] };", "await self.skipWaiting();", "await self.clients.claim();", 'if (request.destination === "style" || /\\.css$/i.test(path)) return;']) assert.equal(src.includes(s), true, s);
});

test("the cache name changes with the shipped asset list", () => {
  const src = readFileSync(new URL(PRECACHE, import.meta.url), "utf8");
  assert.match(src, /cache = shellCacheName\(sha, assets\);/);
  assert.equal(src.includes("cache: `fieldview-shell-${sha}`"), false);
  const file = fileURLToPath(new URL(PRECACHE, import.meta.url));
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", `import { shellCacheName } from ${JSON.stringify(file)}; console.log(JSON.stringify([shellCacheName("abc", ["/assets/a.js"]), shellCacheName("abc", ["/assets/b.js"]), shellCacheName("abc", ["/assets/a.js"])]))`], { encoding: "utf8" });
  const [a, b, again] = JSON.parse(out.trim()) as string[];
  assert.match(a, /^fieldview-shell-[0-9a-f]{12}$/);
  assert.notEqual(a, b);
  assert.equal(a, again);
});

test("styles.css, styles.shipped.css, the restore files, s9, s10 and restore-proc.css are unchanged", () => {
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(sha(path), expected, path);
});
