import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

const sha = (path: string) => createHash("sha256").update(readFileSync(new URL(path, import.meta.url))).digest("hex");
const FILE = "../../restore-data.css";
const FILE_SHA = "51a2f930e238e42a7d6e62b1da0a4b5df5739b7812cc0bd1cf61ed113910f402";
const STYLES_1986 = "8b0179397e04a0e7c5b95803b34c0fcaaf1e9d89de4bdbba611e7103a448be66";
const LOCKS: Record<string, string> = {
  "./soil-status.ts": "34d925c8739f537d1f42c7fdd184fe3465edfc45654b626863423bdffb8c8790",
  "./conditioning.ts": "4a88c5231169da4d65290ae8f6416264c2721e04bf1b947ec92483d76e2eb804",
  "./soil-unit.ts": "876b4aedc0dc5eece1323d5edf405dc9a77f812e30a2ee47b431df524dcfbcfa",
  "./crop-pack.ts": "119cfea86f7fece94c28fae341ee2b5c565ead639dd5395586f634e9ed377b83",
  "./croppack-rules.json": "1d09cfe44b1e2095f8feed79c252d6f6235129d5bb9032b0e506205a3588eae0",
  "./budget.ts": "7e5d5b1bd1531eff1f0cac79203f5988986dbcc108c9c42423f35a069231efe1",
  "./sends.ts": "2d86d3fec6c40ba8a74bb72fa9c32143e5cb3a635aa76bb2f97da3ffbfae81b7",
  "./budget-stage.ts": "85d0232fc550ce9215aae78583d3addcd5a4f133785a576fbaec7dc604458136",
  "./stock.ts": "3856bd17932a5f2de1546f496cfa8f06b149d78751e7f70a181582c6cb038663",
  "./soil-sources.ts": "64a3650c13db07225b59b3941e493553621fa170d1930215d650c97dfb413953",
  "./soil-fit.ts": "8225770a43c1f443b188277ea10e022c465e1372196e0047b4727122a2ecb8d9",
  "./soil-overview.ts": "bb8e77fe034ecf063fe95d1c63176a1fd6104f4e04649d5a11a18f4c459d3a3e",
  "./units.ts": "503436103370a07f2fb1e705dabeaae2fb80e8da76eded7dcf7684748655762a",
  "./cond-notes.ts": "30176582133869822065bf448d3391c88aa946d3cccb26687af386c8793b14cc",
  "../../components/field/soil-screen.tsx": "fd5c2d12c5fec4bbbc5d3c6dc70d6ed210d45ca0937751156e67c2e36fa8dbf1",
  "../../components/field/data-landing.tsx": "1b2c7c8906992014cbf5a7b72ddf0af39a8542fa15f742217dc6d92317f7bbda",
  "../../components/field/stock-screen.tsx": "ef85922488ff89792964fe7dafb322c6cca465da7ea143908fcd4a3ab52eca05",
  "../../styles.shipped.css": "ba6374552717e9803a051261189c5989876bc910ac9de67df94e8072e90214a0",
};

test("restore-data.css is the attached file byte for byte", () => {
  assert.equal(sha(FILE), FILE_SHA);
});

test("restore-data.css keeps the key dt-* rules", () => {
  const css = readFileSync(new URL(FILE, import.meta.url), "utf8");
  for (const s of [".dt-top h1 {", ".dt-page .dt-field {", ".dt-card {", ".dt-morph:not(.is-full)>.dt-extra", ".dt-seg button[aria-pressed=true]", "@keyframes dt-in"]) assert.equal(css.includes(s), true, s);
  assert.equal(css.split("{").length, css.split("}").length);
});

test("restore-data.css is imported and inlined next to styles.css", () => {
  const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
  assert.equal(root.split('import "../restore-data.css";').length - 1, 1);
  assert.match(root, /import restoreDataInline from "\.\.\/restore-data\.css\?inline";/);
  assert.match(root, /String\(appCssInline[^)]*\brestoreDataInline\b[^)]*\)/);
  assert.equal(root.includes('import appCssInline from "../styles.css?inline";'), true);
});

test("styles.css first 1986 lines and locked files are unchanged", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const head = css.split("\n").slice(0, 1986).join("\n") + "\n";
  assert.equal(createHash("sha256").update(head).digest("hex"), STYLES_1986);
  assert.equal(css.includes(".dt-"), false);
  for (const [path, expected] of Object.entries(LOCKS)) assert.equal(sha(path), expected, path);
});
