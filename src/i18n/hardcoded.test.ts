import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import ts from "typescript";

const root = join(import.meta.dirname, "../..");
const locked = new Set([
  "src/components/field/soil-screen.tsx",
  "src/components/field/data-landing.tsx",
  "src/components/field/stock-screen.tsx",
]);
const unitOnly = /^(lb|oz|gal|ft|ac|in|ha|kg|t|L|m|°F|°C|F|C|lb\/ac|oz\/ac|t\/ac|gal\/ac|g\/ac|gal\/hr|gal\/vine|lb\/gal|kg\/L|kg\/ha|t\/ha|L\/ha|mm|gph|h|°Bx|pH|N|P|K|Mg|Ca|S|Zn|B|Mn|Fe|Cu|NH4|K2O|P₂O₅|P2O5|NO3|NH₄)$/;
const citation = /WSU|UCCE|\bUC\b|CDFA|\bEPA\b|\bOSU\b|Peacock|Christensen|EM111|\bNG\d|ANR|Kocide/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith(".tsx")) out.push(path);
  }
  return out;
}

function bare(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 2 || !/[A-Za-z]/.test(trimmed)) return false;
  if (unitOnly.test(trimmed)) return false;
  if (citation.test(trimmed)) return false;
  return true;
}

test("components do not add a hardcoded user-visible string", () => {
  const hits: string[] = [];
  const files = [
    ...walk(join(root, "src/components")),
    ...walk(join(root, "src/routes")),
    join(root, "src/lib/error-component.tsx"),
  ];
  for (const path of files) {
    const file = relative(root, path).replaceAll("\\", "/");
    if (locked.has(file) || file.endsWith(".test.tsx")) continue;
    const text = readFileSync(path, "utf8");
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node: ts.Node) {
      if (ts.isJsxText(node) && bare(node.getText(sf))) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        hits.push(`${file}:${line}: ${node.getText(sf).trim()}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
  }
  assert.deepEqual(hits, []);
});
