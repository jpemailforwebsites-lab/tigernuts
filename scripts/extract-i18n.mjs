/**
 * Pull user-visible English into src/i18n/en.ts and wrap call sites with tx().
 * Byte-locked files are catalogued but not edited.
 * Run: node scripts/extract-i18n.mjs
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const root = join(import.meta.dirname, "..");
const locked = new Set([
  "src/components/field/soil-screen.tsx",
  "src/components/field/data-landing.tsx",
  "src/components/field/stock-screen.tsx",
  "src/lib/field/soil-status.ts",
  "src/lib/field/conditioning.ts",
  "src/lib/field/soil-unit.ts",
  "src/lib/field/crop-pack.ts",
  "src/lib/field/budget.ts",
  "src/lib/field/sends.ts",
  "src/lib/field/budget-stage.ts",
  "src/lib/field/stock.ts",
  "src/lib/field/soil-sources.ts",
  "src/lib/field/soil-fit.ts",
  "src/lib/field/soil-overview.ts",
  "src/lib/field/units.ts",
  "src/lib/field/cond-notes.ts",
]);
const skipLib = new Set([
  "src/lib/field/demo.ts",
  "src/lib/field/types.ts",
  "src/lib/field/doc.ts",
  "src/lib/field/csv.ts",
  "src/lib/field/server.ts",
]);
const unitOnly = /^(lb|oz|gal|ft|ac|in|ha|kg|t|L|m|°F|°C|F|C|lb\/ac|oz\/ac|t\/ac|gal\/ac|g\/ac|gal\/hr|gal\/vine|lb\/gal|kg\/L|kg\/ha|t\/ha|L\/ha|mm|gph|h|°Bx|pH|N|P|K|Mg|Ca|S|Zn|B|Mn|Fe|Cu|NH4|K2O|P₂O₅|P2O5|NO3|NH₄)$/;
const citation = /WSU|UCCE|\bUC\b|CDFA|\bEPA\b|\bOSU\b|Peacock|Christensen|EM111|\bNG\d|ANR|Kocide/;
const tsProps = new Set(["basis", "sentence", "label", "title", "detail", "prompt", "message", "reason", "lead", "headline", "nearText", "overText", "sprayText", "line", "text", "caption", "hint", "body", "confirm", "placeholder"]);
const jsxAttrs = new Set(["placeholder", "title", "alt", "aria-label", "aria-description", "label"]);
const screens = [
  ["home", "Home"],
  ["field", "Field"],
  ["stock", "Stock"],
  ["apply", "Apply"],
  ["plan", "Plan"],
  ["data", "Data"],
  ["weather", "Weather"],
  ["settings", "Settings"],
  ["sign-in", "Sign-in"],
  ["shared", "shared"],
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

function rel(path) {
  return relative(root, path).replaceAll("\\", "/");
}

function wanted(path) {
  const file = rel(path);
  if (file.endsWith(".test.ts") || file.endsWith(".test.tsx") || file.includes("/i18n/")) return false;
  if (file.startsWith("src/components/") && file.endsWith(".tsx")) return true;
  if (file.startsWith("src/routes/") && file.endsWith(".tsx")) return true;
  if (file === "src/lib/error-component.tsx") return true;
  if (file.startsWith("src/lib/field/") && file.endsWith(".ts") && !skipLib.has(file)) return true;
  return false;
}

function screenFor(file) {
  if (/\/home\/|screens\.tsx|routes\/index\.tsx|TodayLine|HomeAlerts|HomeProjects|FinishToast/.test(file)) return "home";
  if (/stock|ReceiveSheet|MovementLog|ProductLots/.test(file)) return "stock";
  if (/\/apply\/|Foliar|cap-track|stage-rail/.test(file)) return "apply";
  if (/plan-screen|stage-bar|stage-check|heat-strip|baby-plan|phenology/.test(file)) return "plan";
  if (/weather/.test(file)) return "weather";
  if (/login/.test(file)) return "sign-in";
  if (/[Ss]ettings|panels\.tsx|warn-settings|thresholds|privacy/.test(file)) return "settings";
  if (/data-landing|data-reports|focus\.tsx/.test(file)) return "data";
  if (/field-app|map-|water-|book-pages|vine-|labor-|harvest|setup-field|new-field|FieldHeader/.test(file)) return "field";
  return "shared";
}

function visible(text, kind) {
  const trimmed = text.trim();
  if (trimmed.length < 2 || !/[A-Za-z]/.test(trimmed)) return false;
  if (unitOnly.test(trimmed)) return false;
  if (citation.test(trimmed)) return false;
  if (/^(https?:|\/|\.\/|@\/)/.test(trimmed)) return false;
  if (kind === "ts" && !/\s/.test(trimmed)) return false;
  if (trimmed.length > 400) return false;
  return true;
}

function slug(text) {
  const parts = text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  return parts.join("-") || "text";
}

function propName(node) {
  if (!node.parent || !ts.isPropertyAssignment(node.parent)) return "";
  const name = node.parent.name;
  if (ts.isIdentifier(name)) return name.text;
  if (ts.isStringLiteral(name)) return name.text;
  return "";
}

function inTx(node) {
  let cur = node.parent;
  while (cur) {
    if (ts.isCallExpression(cur) && ts.isIdentifier(cur.expression) && (cur.expression.text === "tx" || cur.expression.text === "t")) return true;
    cur = cur.parent;
  }
  return false;
}

function jsxCall(node) {
  let cur = node.parent;
  while (cur) {
    if (ts.isCallExpression(cur) && ts.isIdentifier(cur.expression) && (cur.expression.text === "jsx" || cur.expression.text === "jsxs")) return true;
    if (ts.isJsxAttribute(cur) || ts.isJsxElement(cur) || ts.isJsxSelfClosingElement(cur)) return false;
    cur = cur.parent;
  }
  return false;
}

const catalog = new Map();
const keyUse = new Map();

function add(text, file, where, lockedFile) {
  const trimmed = text.trim();
  let row = catalog.get(trimmed);
  if (!row) {
    const screen = screenFor(file);
    let base = `${screen}.${slug(trimmed)}`;
    let key = base;
    let n = 2;
    while (keyUse.has(key)) key = `${base}-${n++}`;
    keyUse.set(key, trimmed);
    const tight = ["Home", "Field", "Stock", "Apply", "Plan", "Data"].includes(trimmed)
      ? " Tab label: English is one short word; longer text ellipsizes in the tab bar."
      : trimmed.length <= 18
        ? " Short label."
        : "";
    row = { key, screen, places: new Set(), locked: false, tight };
    catalog.set(trimmed, row);
  }
  row.places.add(`${file} · ${where}`);
  if (lockedFile) row.locked = true;
  return row;
}

function quote(text) {
  return JSON.stringify(text);
}

const files = walk(join(root, "src")).filter(wanted);
let edited = 0;
for (const path of files) {
  const file = rel(path);
  const text = readFileSync(path, "utf8");
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const edits = [];
  const isLocked = locked.has(file);
  function consider(node, raw, where, style) {
    if (!visible(raw, style === "ts" ? "ts" : "jsx")) return;
    const row = add(raw.trim(), file, where, isLocked);
    if (isLocked || inTx(node)) {
      row.wired = inTx(node);
      return;
    }
    const start = node.getStart(sf);
    const end = node.getEnd();
    if (style === "jsx-text") {
      const slice = text.slice(start, end);
      const trimmed = slice.trim();
      const at = slice.indexOf(trimmed);
      if (at < 0) return;
      edits.push({ start: start + at, end: start + at + trimmed.length, next: `{tx(${quote(trimmed)})}` });
    } else if (style === "attr") {
      edits.push({ start, end, next: `{tx(${quote(raw)})}` });
    } else {
      edits.push({ start, end, next: `tx(${quote(raw)})` });
    }
    row.wired = true;
  }
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "tx") {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteral(arg)) add(arg.text, file, "tx", isLocked);
    }
    if (ts.isJsxText(node)) consider(node, node.getText(sf), "jsx text", "jsx-text");
    else if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) {
      const name = node.name.getText(sf);
      if (jsxAttrs.has(name)) consider(node.initializer, node.initializer.text, name, "attr");
    } else if (ts.isStringLiteral(node) && propName(node) === "children" && jsxCall(node)) {
      consider(node, node.text, "jsx()", "expr");
    } else if (ts.isStringLiteral(node) && ts.isArrayLiteralExpression(node.parent) && propName(node.parent) === "children" && jsxCall(node)) {
      consider(node, node.text, "jsx()", "expr");
    } else if (!file.endsWith(".tsx") && ts.isStringLiteral(node)) {
      const prop = propName(node);
      const ret = node.parent && ts.isReturnStatement(node.parent);
      if ((ret || tsProps.has(prop)) && visible(node.text, "ts")) consider(node, node.text, ret ? "return" : prop, "expr");
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  if (!edits.length) continue;
  edits.sort((a, b) => b.start - a.start);
  let next = text;
  for (const edit of edits) next = next.slice(0, edit.start) + edit.next + next.slice(edit.end);
  if (!next.includes('from "@/i18n/runtime"') && !next.includes("from '@/i18n/runtime'")) {
    let last = 0;
    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st)) last = st.end;
    }
    const line = `\nimport { tx } from "@/i18n/runtime";\n`;
    next = last === 0 ? `${line}${next}` : `${next.slice(0, last)}${line}${next.slice(last)}`;
  }
  writeFileSync(path, next);
  edited += 1;
}

const extra = [
  ["plan.stage.dormant", "Dormant", "Plan · stage name stored as Dormant, translated only on display"],
  ["plan.stage.budbreak", "Budbreak", "Plan · stage name"],
  ["plan.stage.shoot", "Shoot", "Plan · stage name"],
  ["plan.stage.bloom", "Bloom", "Plan · stage name"],
  ["plan.stage.set", "Set", "Plan · stage name"],
  ["plan.stage.lag", "Lag", "Plan · stage name"],
  ["plan.stage.veraison", "Veraison", "Plan · stage name. Tight stage chip, about 76px."],
  ["plan.stage.harvest", "Harvest", "Plan · stage name"],
  ["plan.stage.post", "Post", "Plan · stage chip. The sentence form is Post-harvest."],
  ["plan.stage.postHarvest", "Post-harvest", "Plan · stageLabel for Post"],
  ["plan.stage.grow", "Grow", "Plan · young-vine stage"],
  ["shared.plural.one", "{count} item", "shared · plural one. Portuguese also needs many."],
  ["shared.plural.other", "{count} items", "shared · plural other"],
  ["shared.plural.many", "{count} items", "shared · plural many (Portuguese millions); falls back to other if unused"],
  ["week.short.0", "Su", "shared · week header, Sunday. Two letters. es: Do. pt-BR: Dom."],
  ["week.short.1", "Mo", "shared · week header, Monday. es: Lu. pt-BR: Seg."],
  ["week.short.2", "Tu", "shared · week header, Tuesday. es: Ma. pt-BR: Ter."],
  ["week.short.3", "We", "shared · week header, Wednesday. es: Mi. pt-BR: Qua."],
  ["week.short.4", "Th", "shared · week header, Thursday. es: Ju. pt-BR: Qui."],
  ["week.short.5", "Fr", "shared · week header, Friday. es: Vi. pt-BR: Sex."],
  ["week.short.6", "Sa", "shared · week header, Saturday. es: Sá. pt-BR: Sáb."],
  ["week.abbr.0", "Sun", "shared · weekday name, Sunday. es uses Lu Ma Mi Ju Vi Sá Do."],
  ["week.abbr.1", "Mon", "shared · weekday name, Monday."],
  ["week.abbr.2", "Tue", "shared · weekday name, Tuesday."],
  ["week.abbr.3", "Wed", "shared · weekday name, Wednesday."],
  ["week.abbr.4", "Thu", "shared · weekday name, Thursday."],
  ["week.abbr.5", "Fri", "shared · weekday name, Friday."],
  ["week.abbr.6", "Sat", "shared · weekday name, Saturday."],
];
for (const [key, english, note] of extra) {
  if (![...catalog.values()].some((row) => row.key === key)) {
    catalog.set(`__extra:${key}`, { key, screen: key.split(".")[0], places: new Set([note]), locked: false, tight: note, english });
  }
}

const rows = [...catalog.entries()].map(([english, row]) => ({
  english: row.english ?? english,
  ...row,
}));
rows.sort((a, b) => a.key.localeCompare(b.key));
const enLines = rows.map((row) => `  ${JSON.stringify(row.key)}: ${JSON.stringify(row.english)},`).join("\n");
const noteLines = rows.map((row) => {
  const places = [...row.places].slice(0, 4).join("; ");
  const more = row.places.size > 4 ? `; +${row.places.size - 4} more` : "";
  const lock = row.locked ? " Byte-locked file: catalogued, still hardcoded until that lock is lifted." : "";
  const screenName = screens.find((item) => item[0] === row.screen)?.[1] ?? "shared";
  const note = `${screenName} · ${places}${more}.${row.tight || ""}${lock}`;
  return `  ${JSON.stringify(row.key)}: ${JSON.stringify(note)},`;
}).join("\n");

writeFileSync(join(root, "src/i18n/en.ts"), `/** English source catalog. Generated by scripts/extract-i18n.mjs. */\nexport const en = {\n${enLines}\n} as const;\n\nexport type MessageKey = keyof typeof en;\n`);
writeFileSync(join(root, "src/i18n/notes.ts"), `/** Translator notes. Generated by scripts/extract-i18n.mjs. */\nexport const contextNotes: Record<string, string> = {\n${noteLines}\n};\n`);

const { buildStringsCsv } = await import("../src/i18n/sheet.ts");
writeFileSync(join(root, "i18n/strings-en.csv"), buildStringsCsv());
console.log(`catalog ${rows.length} keys, edited ${edited} files`);
