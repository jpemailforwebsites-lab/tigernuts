import { checkFieldShape, expandField, membershipDelta, normalizeDoc, normalizeProject, proposeEdge } from "./doc.ts";
import { cellIndex, cellKey } from "./math.ts";
import {
  cleanFert,
  cleanHarvest,
  cleanPheno,
  cleanSample,
  cleanScout,
  cleanSoil,
  fertIssues,
  harvestIssues,
  normalizeVarietal,
  phenoIssues,
  sampleIssues,
  scoutIssues,
  soilIssues,
  varietalIssues,
} from "./season.ts";
import { normalizeSprays } from "./agenda.ts";
import { DEFAULT_DRIP, MAP_COLORS, type FieldDoc, type LaborEntry, type MaintEntry, type Op, type ProjectEntry, type Schedule, type Spray, type Valve, type ValveSettings, type WaterPrefs, type WaterRun } from "./types.ts";
import { cleanPosts } from "./posts.ts";
import { cleanBuild } from "./build.ts";
import { isLaborCategory } from "./labor.ts";
import { displayValveName, formatDay, isDateOnly, isTimeHM, parseHours } from "./units.ts";
import { manualError, normalizeThresholds, normalizeWeatherBook, normalizeWeatherPoint } from "./weather.ts";
import { cleanWeatherWarn, warnDefaults } from "./warn.ts";

export type ApplyResult = { ok: true; doc: FieldDoc } | { ok: false; reason: string };

const STRUCTURAL = new Set(["field.create", "field.delete", "field.purge", "field.restore", "field.expand", "field.replace"]);

export function isStructural(op: Op): boolean {
  return STRUCTURAL.has(op.type);
}

/** A repeat save of the same hours entry. Edits that change the entry are not repeats. */
export function sameLaborEntry(a: LaborEntry, b: LaborEntry): boolean {
  const hoursA = parseHours(a.hours);
  const hoursB = parseHours(b.hours);
  return a.id === b.id
    && a.date === b.date
    && a.task.trim() === b.task.trim()
    && hoursA != null
    && hoursA === hoursB
    && (a.category ?? "misc") === (b.category ?? "misc")
    && (a.varietalId ?? "") === (b.varietalId ?? "")
    && (a.valveId ?? "") === (b.valveId ?? "")
    && (a.projectId ?? "") === (b.projectId ?? "")
    && (a.projectName ?? "").trim().toLowerCase() === (b.projectName ?? "").trim().toLowerCase()
    && (a.note ?? "").trim() === (b.note ?? "").trim()
    && a.crew === b.crew
    && (a.workers ?? "").trim() === (b.workers ?? "").trim();
}

function clientKey(op: Op): string {
  return "clientId" in op && typeof op.clientId === "string" ? op.clientId : "";
}

/** A second send of the same save or the same mark. The first one already counts. */
export function isDuplicateOp(op: Op, queued: Op[]): boolean {
  const key = clientKey(op);
  return queued.some((item) => {
    if (item.id === op.id) return true;
    if (op.type === "paint" && item.type === "paint" && key && clientKey(item) === key) return true;
    const left = laborWriteEntry(op);
    const right = laborWriteEntry(item);
    return !!left && !!right && left.id === right.id && sameLaborEntry(right, left);
  });
}

export function touchedCells(doc: FieldDoc | null, op: Op): string[] {
  if (op.type === "paint") return unique(op.cells.map((cell) => cellKey(cell.r, cell.v)));
  if (op.type === "assign" || op.type === "valve.create" || op.type === "varietal.create") {
    return unique(op.cells.map((cell) => cellKey(cell.r, cell.v)));
  }
  if (op.type === "edges") {
    if (!doc) return [];
    const keys: string[] = [];
    for (const row of op.rows) keys.push(...membershipDelta(doc.vinesPerRow, row.row, row.before, row.after));
    return unique(keys);
  }
  if (op.type === "entity.delete") {
    if (!doc) return [];
    const keys: string[] = [];
    const ids = op.kind === "valve" ? doc.valveIds : doc.varietalIds;
    ids.forEach((id, index) => {
      if (id !== op.entityId) return;
      const row = Math.floor(index / doc.vinesPerRow) + 1;
      const vine = (index % doc.vinesPerRow) + 1;
      keys.push(cellKey(row, vine));
    });
    return keys;
  }
  return [];
}

export function summarizeOp(op: Op): string {
  switch (op.type) {
    case "field.create":
      return `Created ${op.doc.name}`;
    case "field.meta":
      return "Updated field info";
    case "field.posts":
      return "Updated trellis posts";
    case "field.build":
      return "Updated build settings";
    case "field.delete":
      return "Moved the field to trash";
    case "field.purge":
      return "Deleted the field forever";
    case "field.restore":
      return "Restored the field";
    case "field.expand":
      return "Expanded the field";
    case "field.replace":
      return `Imported ${op.doc.name}`;
    case "paint":
      return `Painted ${op.cells.length} ${op.cells.length === 1 ? "vine" : "vines"}`;
    case "edges":
      return `Moved posts on ${op.rows.length} ${op.rows.length === 1 ? "row" : "rows"}`;
    case "valve.create":
      return `Grouped a valve · ${displayValveName(op.valve.name)}`;
    case "varietal.create":
      return `Grouped a varietal · ${op.varietal.name}`;
    case "assign":
      return op.kind === "valve" ? "Assigned a valve" : "Assigned a varietal";
    case "entity.delete":
      return op.kind === "valve" ? "Removed a valve" : "Removed a varietal";
    case "valve.patch":
      return op.settings ? "Updated valve flow" : "Updated a valve";
    case "run.upsert":
      return op.run.status === "skipped" ? `Skipped water · ${op.run.minutes} min` : `Logged water · ${op.run.minutes} min`;
    case "run.delete":
      return "Deleted a water run";
    case "schedule.upsert":
      return "Updated a schedule";
    case "schedule.delete":
      return "Deleted a schedule";
    case "maint.add":
      return op.entry.kind === "emitter" ? "Logged emitter work" : "Logged line work";
    case "maint.delete":
      return "Deleted a maintenance note";
    case "labor.upsert":
    case "labor.add":
    case "labor.update":
      return `Hours · ${op.entry.hours} h ${op.entry.task}`;
    case "labor.delete":
      return "Deleted hours";
    case "labor.bulkAdd":
      return `Imported ${op.entries.length} labor ${op.entries.length === 1 ? "entry" : "entries"}`;
    case "project.upsert":
    case "project.add":
    case "project.update":
      return `Project · ${op.project.name || "Project"}`;
    case "project.delete":
      return "Project removed";
    case "spray.upsert":
      return `Logged a spray · ${op.spray.product}`;
    case "spray.delete":
      return "Deleted a spray";
    case "water.prefs":
      return "Updated water settings";
    case "weather.prefs":
      return "Updated weather settings";
    case "weather.manual":
      return `Logged a gauge reading · ${formatDay(op.entry.date)}`;
    case "weather.manual.delete":
      return "Removed a gauge reading";
    case "weather.frost":
      return `Noted a frost · ${formatDay(op.note.date)}`;
    case "weather.point":
      return op.point.kind === "grid" ? "Using the field weather grid" : "Chose a weather station";
    case "weather.warn":
      return "Updated weather warnings";
    case "varietal.patch":
      return `Updated ${op.varietal.name}`;
    case "pheno.upsert":
      return `Logged ${op.entry.kind} · ${formatDay(op.entry.date)}`;
    case "pheno.delete":
      return "Deleted a phenology date";
    case "ripeness.upsert":
      return `Logged ripeness · ${formatDay(op.sample.date)}`;
    case "ripeness.delete":
      return "Deleted a ripeness sample";
    case "harvest.upsert":
      return `Logged a pick · ${op.record.tons} t`;
    case "harvest.delete":
      return "Deleted a harvest record";
    case "scout.upsert":
      return op.log.kind === "disease" ? `Logged disease · ${formatDay(op.log.date)}` : `Logged ${op.log.kind} · ${formatDay(op.log.date)}`;
    case "scout.delete":
      return "Deleted a log";
    case "soil.upsert":
      if (op.entry.testId) return `Logged test ${op.entry.element ?? ""} · cap x${op.entry.capBefore ?? 1} to x${op.entry.capAfter ?? 1}`;
      return op.entry.kind === "soil" ? "Logged a soil sample" : "Logged a petiole sample";
    case "soil.delete":
      return "Deleted a sample";
    case "fert.upsert":
      return `Logged fertilizer · ${op.entry.product}`;
    case "fert.delete":
      return "Deleted a fertilizer note";
    default:
      return "Edit";
  }
}

export function applyOp(doc: FieldDoc | null, op: Op): ApplyResult {
  if (op.type === "field.create" || op.type === "field.replace") {
    const incoming = normalizeDoc(op.doc);
    const check = checkFieldShape(incoming);
    if (!check.ok) return check;
    const next = structuredClone(incoming);
    next.id = op.fieldId;
    next.name = next.name.trim();
    if (op.type === "field.replace" && doc) {
      const prior = normalizeDoc(doc);
      next.version = prior.version;
      next.createdAt = prior.createdAt;
    }
    return { ok: true, doc: next };
  }
  if (!doc || doc.id !== op.fieldId) return { ok: false, reason: "That field is not on this phone." };
  const base = normalizeDoc(doc);
  if (base.deletedAt && op.type !== "field.restore" && op.type !== "field.purge") {
    return { ok: false, reason: "Restore the field from trash before editing it." };
  }
  if (op.type === "field.delete") {
    return { ok: true, doc: { ...base, deletedAt: new Date().toISOString() } };
  }
  if (op.type === "field.purge") {
    if (!base.deletedAt) return { ok: false, reason: "Move the field to trash before deleting it forever." };
    return { ok: true, doc: { ...base, purgedAt: new Date().toISOString() } };
  }
  if (op.type === "field.restore") {
    return { ok: true, doc: { ...base, deletedAt: null, purgedAt: null } };
  }
  if (op.type === "field.meta") {
    const next = {
      ...base,
      ...op.patch,
      name: (op.patch.name ?? base.name).trim(),
      property: (op.patch.property ?? base.property ?? "").trim().slice(0, 40),
    };
    const check = checkFieldShape(next);
    if (!check.ok) return check;
    return { ok: true, doc: next };
  }
  if (op.type === "field.posts") {
    const posts = cleanPosts(op.posts);
    if (!posts) return { ok: false, reason: "Posts need 2 to 12 plants between them." };
    return { ok: true, doc: { ...base, posts } };
  }
  if (op.type === "field.build") {
    const build = cleanBuild(op.build);
    if (!build) return { ok: false, reason: "Check the build settings." };
    return { ok: true, doc: { ...base, build } };
  }
  if (op.type === "field.expand") {
    const expanded = expandField(base, op);
    if (!expanded.ok) return expanded;
    return expanded;
  }
  if (op.type === "paint") {
    if (op.cells.length === 0) return { ok: false, reason: "Nothing to paint." };
    const next = structuredClone(base);
    const seen = new Set<string>();
    for (const cell of op.cells) {
      if (!inGrid(next, cell.r, cell.v)) return { ok: false, reason: "A painted vine is off the map." };
      const key = cellKey(cell.r, cell.v);
      if (seen.has(key)) return { ok: false, reason: "The same vine is painted twice." };
      seen.add(key);
      if (!isState(cell.state)) return { ok: false, reason: "Unknown vine state." };
      next.states[cellIndex(next.vinesPerRow, cell.r, cell.v)] = cell.state;
      if (op.savedBy) {
        const who = { ...(next.markSavedBy ?? {}) };
        who[key] = op.savedBy;
        next.markSavedBy = who;
      }
      if (op.deviceLabel) {
        const devices = { ...(next.markDevice ?? {}) };
        devices[key] = op.deviceLabel;
        next.markDevice = devices;
      }
    }
    return { ok: true, doc: next };
  }
  if (op.type === "edges") {
    const next = structuredClone(base);
    for (const row of op.rows) {
      const proposed = proposeEdge(next, row.row, row.after);
      if (!proposed.ok) return proposed;
      next.edges[row.row - 1] = proposed.edge;
    }
    return { ok: true, doc: next };
  }
  if (op.type === "valve.create") {
    const name = op.valve.name?.trim() ?? "";
    if (!name || name.length > 40) return { ok: false, reason: "Valve name must be 1 to 40 characters." };
    if (nameTaken(base.valves, name, op.valve.id)) return { ok: false, reason: "A valve already uses that name." };
    if (!isMapColor(op.valve.color)) return { ok: false, reason: "Pick one of the valve colors." };
    const notes = (op.valve.notes ?? "").trim();
    if (notes.length > 500) return { ok: false, reason: "Keep valve notes under 500 characters." };
    const settings = Array.isArray(op.valve.settings) && op.valve.settings.length
      ? op.valve.settings
      : [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: "1970-01-01" }];
    for (const row of settings) {
      const reason = validSettings(row);
      if (reason) return { ok: false, reason };
    }
    const next = structuredClone(base);
    if (next.valves.some((valve) => valve.id === op.valve.id)) {
      return { ok: false, reason: "That valve already exists." };
    }
    next.valves.push({
      id: op.valve.id,
      name,
      color: op.valve.color,
      notes,
      deletedAt: null,
      settings: settings.map((row) => ({ emitters: row.emitters, gph: row.gph, from: row.from })),
    });
    const assigned = assignIds(next, "valve", op.valve.id, op.cells);
    if (!assigned.ok) return assigned;
    return { ok: true, doc: next };
  }
  if (op.type === "varietal.create") {
    if (!op.varietal.name.trim() || op.varietal.name.trim().length > 40) {
      return { ok: false, reason: "Varietal name must be 1 to 40 characters." };
    }
    const next = structuredClone(base);
    if (next.varietals.some((varietal) => varietal.id === op.varietal.id)) {
      return { ok: false, reason: "That varietal already exists." };
    }
    const stored = normalizeVarietal({ ...op.varietal, name: op.varietal.name.trim(), deletedAt: null });
    if (!stored) return { ok: false, reason: "That varietal is missing an id." };
    const reason = varietalIssues(stored, next.varietals);
    if (reason) return { ok: false, reason };
    next.varietals.push(stored);
    if (op.cells.length === 0) return { ok: true, doc: next };
    const assigned = assignIds(next, "varietal", op.varietal.id, op.cells);
    if (!assigned.ok) return assigned;
    return { ok: true, doc: next };
  }
  if (op.type === "assign") {
    const next = structuredClone(base);
    if (op.targetId !== "") {
      const list = op.kind === "valve" ? next.valves : next.varietals;
      const entity = list.find((item) => item.id === op.targetId && !item.deletedAt);
      if (!entity) return { ok: false, reason: "That group is not on the field." };
    }
    const assigned = assignIds(next, op.kind, op.targetId, op.cells);
    if (!assigned.ok) return assigned;
    return { ok: true, doc: next };
  }
  if (op.type === "entity.delete") {
    const next = structuredClone(base);
    const list = op.kind === "valve" ? next.valves : next.varietals;
    const entity = list.find((item) => item.id === op.entityId);
    if (!entity) return { ok: false, reason: "That group is already gone." };
    entity.deletedAt = new Date().toISOString();
    const ids = op.kind === "valve" ? next.valveIds : next.varietalIds;
    for (let i = 0; i < ids.length; i += 1) if (ids[i] === op.entityId) ids[i] = "";
    return { ok: true, doc: next };
  }
  if (op.type === "valve.patch") {
    const next = structuredClone(base);
    const valve = next.valves.find((item) => item.id === op.valveId);
    if (!valve) return { ok: false, reason: "That valve is not on the field." };
    if (op.name != null) {
      const name = op.name.trim();
      if (!name || name.length > 40) return { ok: false, reason: "Valve name must be 1 to 40 characters." };
      if (nameTaken(next.valves, name, valve.id)) return { ok: false, reason: "A valve already uses that name." };
      valve.name = name;
    }
    if (op.color != null) {
      if (!isMapColor(op.color)) return { ok: false, reason: "Pick one of the valve colors." };
      valve.color = op.color;
    }
    if (op.notes != null) {
      const notes = op.notes.trim();
      if (notes.length > 500) return { ok: false, reason: "Keep valve notes under 500 characters." };
      valve.notes = notes;
    }
    if (op.cappedEmitters != null) {
      const capped = op.cappedEmitters;
      if (!Number.isInteger(capped) || capped < 0 || capped > 100) return { ok: false, reason: "Capped emitters must be a whole number from 0 to 100." };
      valve.cappedEmitters = capped;
    }
    if (op.settings) {
      const reason = validSettings(op.settings);
      if (reason) return { ok: false, reason };
      const latest = valve.settings.reduce((max, row) => (row.from > max ? row.from : max), "");
      if (latest && op.settings.from < latest) {
        return { ok: false, reason: "Flow settings can't start before the latest change." };
      }
      const index = valve.settings.findIndex((row) => row.from === op.settings!.from);
      if (index >= 0) valve.settings[index] = { ...op.settings };
      else valve.settings.push({ ...op.settings });
      valve.settings.sort((a, b) => (a.from < b.from ? -1 : 1));
    }
    return { ok: true, doc: next };
  }
  if (op.type === "run.upsert") {
    const reason = validRun(base, op.run);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const index = next.runs.findIndex((run) => run.id === op.run.id);
    const stored = cleanRun(op.run);
    if (index >= 0) next.runs[index] = stored;
    else next.runs.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "run.delete") {
    const next = structuredClone(base);
    next.runs = next.runs.filter((run) => run.id !== op.runId);
    return { ok: true, doc: next };
  }
  if (op.type === "schedule.upsert") {
    const reason = validSchedule(base, op.schedule);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const index = next.schedules.findIndex((item) => item.id === op.schedule.id);
    const stored = cleanSchedule(op.schedule);
    if (index >= 0) next.schedules[index] = stored;
    else next.schedules.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "schedule.delete") {
    const next = structuredClone(base);
    next.schedules = next.schedules.filter((item) => item.id !== op.scheduleId);
    return { ok: true, doc: next };
  }
  if (op.type === "maint.add") {
    const next = structuredClone(base);
    if (next.maintenance.some((item) => item.id === op.entry.id)) return { ok: true, doc: next };
    const reason = validMaint(base, op.entry);
    if (reason) return { ok: false, reason };
    next.maintenance.push({
      id: op.entry.id,
      valveId: op.entry.valveId,
      date: op.entry.date,
      kind: op.entry.kind,
      note: op.entry.note.trim(),
    });
    return { ok: true, doc: next };
  }
  if (op.type === "maint.delete") {
    const next = structuredClone(base);
    next.maintenance = next.maintenance.filter((item) => item.id !== op.entryId);
    return { ok: true, doc: next };
  }
  if (op.type === "labor.upsert" || op.type === "labor.add" || op.type === "labor.update") {
    return applyLaborWrite(base, op.entry);
  }
  if (op.type === "labor.delete") {
    const next = structuredClone(base);
    const when = new Date().toISOString();
    next.labor = next.labor.map((item) => (item.id === op.entryId ? { ...item, deletedAt: when } : item));
    return { ok: true, doc: next };
  }
  if (op.type === "labor.bulkAdd") {
    if (!Array.isArray(op.entries) || op.entries.length === 0 || op.entries.length > 500) {
      return { ok: false, reason: "Import between 1 and 500 labor rows." };
    }
    const next = structuredClone(base);
    next.projects = next.projects ?? [];
    const at = op.at ?? new Date().toISOString();
    if (Array.isArray(op.projects)) {
      for (const project of op.projects) {
        const reason = projectError(project);
        if (reason) return { ok: false, reason };
        const normalized = normalizeProject(project, at);
        if (!normalized) return { ok: false, reason: "That project is missing a name." };
        next.projects = putProject(next.projects, normalized);
      }
    }
    for (const entry of op.entries) {
      const named = (entry.projectName ?? "").trim();
      if (named && !next.projects.some((item) => !item.deletedAt && item.name.trim().toLowerCase() === named.toLowerCase())) {
        const created = normalizeProject({
          id: entry.projectId || crypto.randomUUID(),
          name: named,
          category: isLaborCategory(entry.category) ? entry.category : "field",
          targetHours: null,
          varietalId: entry.varietalId || null,
          valveId: entry.category === "irrigation" ? (entry.valveId || null) : null,
          notes: "",
          status: "active",
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        }, at);
        if (created) {
          next.projects = putProject(next.projects, created);
          entry.projectId = created.id;
          entry.projectName = created.name;
        }
      } else if (named) {
        const found = next.projects.find((item) => !item.deletedAt && item.name.trim().toLowerCase() === named.toLowerCase());
        if (found) {
          entry.projectId = entry.projectId || found.id;
          entry.projectName = entry.projectName || found.name;
          if (isLaborCategory(found.category)) entry.category = found.category;
        }
      }
      if (entry.projectId) {
        const tied = next.projects.find((item) => item.id === entry.projectId && !item.deletedAt);
        if (tied && isLaborCategory(tied.category)) entry.category = tied.category;
      }
      const reason = laborError(next, entry);
      if (reason) return { ok: false, reason };
      const stored = linkLaborProject(next, entry);
      const labor = next.labor.filter((item) => item.id !== stored.id);
      labor.push(stored);
      next.labor = labor;
    }
    next.labor.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.task.localeCompare(b.task)));
    return { ok: true, doc: next };
  }
  if (op.type === "project.upsert" || op.type === "project.add" || op.type === "project.update") {
    const reason = projectError(op.project);
    if (reason) return { ok: false, reason };
    const normalized = normalizeProject(op.project, op.at);
    if (!normalized) return { ok: false, reason: "That project is missing a name." };
    const next = structuredClone(base);
    next.projects = putProject(next.projects ?? [], normalized);
    return { ok: true, doc: next };
  }
  if (op.type === "project.delete") {
    const next = structuredClone(base);
    const when = op.at ?? new Date().toISOString();
    next.projects = (next.projects ?? []).map((item) => item.id === op.projectId ? { ...item, deletedAt: when, updatedAt: when } : item);
    return { ok: true, doc: next };
  }
  if (op.type === "spray.upsert") {
    const reason = sprayError(base, op.spray);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const [stored] = normalizeSprays([op.spray]);
    if (!stored) return { ok: false, reason: "That spray is missing a product or a date." };
    const sprays = next.sprays.filter((item) => item.id !== stored.id);
    sprays.push(stored);
    sprays.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.product.localeCompare(b.product)));
    next.sprays = sprays;
    return { ok: true, doc: next };
  }
  if (op.type === "spray.delete") {
    const next = structuredClone(base);
    next.sprays = next.sprays.filter((item) => item.id !== op.sprayId);
    return { ok: true, doc: next };
  }
  if (op.type === "water.prefs") {
    const reason = validPrefs(op.prefs);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    next.water = {
      efficiency: op.prefs.efficiency,
      rainIn: op.prefs.rainIn,
      rainSkip: op.prefs.rainSkip !== false,
      canopyPct: op.prefs.canopyPct,
      kc: { ...op.prefs.kc },
    };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.prefs") {
    if (op.budBreak != null && op.budBreak !== "" && !isDateOnly(op.budBreak)) {
      return { ok: false, reason: "Bud break needs a real date." };
    }
    if (op.gddMode !== "apr1" && op.gddMode !== "jan1" && op.gddMode !== "biofix") {
      return { ok: false, reason: "Pick a degree-day start." };
    }
    const next = structuredClone(base);
    next.weatherBook = normalizeWeatherBook({
      ...next.weatherBook,
      gddMode: op.gddMode,
      gddModified: op.gddModified,
      budBreak: op.budBreak,
      stageMode: op.stageMode,
      thresholds: normalizeThresholds(op.thresholds),
      winklerContext: typeof op.winklerContext === "string" ? op.winklerContext : next.weatherBook.winklerContext,
    });
    return { ok: true, doc: next };
  }
  if (op.type === "weather.manual") {
    const reason = manualError(op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const manuals = next.weatherBook.manuals.filter((item) => item.date !== op.entry.date);
    manuals.push({
      date: op.entry.date,
      rainIn: op.entry.rainIn,
      lowF: op.entry.lowF,
      hail: op.entry.hail === true,
      windMph: op.entry.windMph,
      note: op.entry.note.trim(),
    });
    manuals.sort((a, b) => (a.date < b.date ? -1 : 1));
    next.weatherBook = { ...next.weatherBook, manuals };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.manual.delete") {
    if (!isDateOnly(op.date)) return { ok: false, reason: "Pick a real date." };
    const next = structuredClone(base);
    next.weatherBook = {
      ...next.weatherBook,
      manuals: next.weatherBook.manuals.filter((item) => item.date !== op.date),
    };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.frost") {
    if (!op.note?.id) return { ok: false, reason: "That frost note is missing an id." };
    if (!isDateOnly(op.note.date)) return { ok: false, reason: "Pick a real date." };
    if ((op.note.note ?? "").length > 200) return { ok: false, reason: "Keep the note under 200 characters." };
    const next = structuredClone(base);
    const notes = next.weatherBook.frostNotes.filter((item) => item.date !== op.note.date && item.id !== op.note.id);
    notes.push({ id: op.note.id, date: op.note.date, note: op.note.note.trim() });
    next.weatherBook = { ...next.weatherBook, frostNotes: notes };
    return { ok: true, doc: next };
  }
  if (op.type === "weather.point") {
    const point = normalizeWeatherPoint(op.point);
    if (op.point.kind === "azmet" && point.kind !== "azmet") {
      return { ok: false, reason: "That AZMET station is not in the network list." };
    }
    if (op.point.kind === "asos" && point.kind !== "asos") {
      return { ok: false, reason: "That station is missing a location." };
    }
    return { ok: true, doc: { ...base, weatherPoint: point } };
  }
  if (op.type === "weather.warn") {
    const warn = cleanWeatherWarn(op.warn);
    const lim = { ...warnDefaults(base), ...warn.adjust };
    if (lim.freezeF > lim.frostWatchF) return { ok: false, reason: "Freeze warning must be at or below frost watch." };
    return { ok: true, doc: { ...base, weatherWarn: warn } };
  }
  if (op.type === "varietal.patch") {
    const next = structuredClone(base);
    const index = next.varietals.findIndex((item) => item.id === op.varietal.id);
    if (index < 0) return { ok: false, reason: "That varietal is not on the field." };
    const stored = normalizeVarietal({ ...op.varietal, id: next.varietals[index].id, deletedAt: next.varietals[index].deletedAt });
    if (!stored) return { ok: false, reason: "That varietal is missing an id." };
    const reason = varietalIssues(stored, next.varietals);
    if (reason) return { ok: false, reason };
    next.varietals[index] = stored;
    return { ok: true, doc: next };
  }
  if (op.type === "pheno.upsert") {
    const reason = phenoIssues(base, op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanPheno(op.entry);
    const index = next.phenology.findIndex((item) => item.id === stored.id || (item.varietalId === stored.varietalId && item.kind === stored.kind && item.date.slice(0, 4) === stored.date.slice(0, 4)));
    if (index >= 0) next.phenology[index] = { ...stored, id: next.phenology[index].id };
    else next.phenology.push(stored);
    next.phenology.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "pheno.delete") {
    const next = structuredClone(base);
    next.phenology = next.phenology.filter((item) => item.id !== op.entryId);
    return { ok: true, doc: next };
  }
  if (op.type === "ripeness.upsert") {
    const reason = sampleIssues(base, op.sample);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanSample(op.sample);
    const index = next.ripeness.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.ripeness[index] = stored;
    else next.ripeness.push(stored);
    next.ripeness.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "ripeness.delete") {
    const next = structuredClone(base);
    next.ripeness = next.ripeness.filter((item) => item.id !== op.sampleId);
    return { ok: true, doc: next };
  }
  if (op.type === "harvest.upsert") {
    const reason = harvestIssues(base, op.record);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanHarvest(op.record);
    const index = next.harvests.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.harvests[index] = stored;
    else next.harvests.push(stored);
    next.harvests.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "harvest.delete") {
    const next = structuredClone(base);
    next.harvests = next.harvests.filter((item) => item.id !== op.recordId);
    return { ok: true, doc: next };
  }
  if (op.type === "scout.upsert") {
    const reason = scoutIssues(base, op.log);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanScout(op.log);
    const index = next.scouts.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.scouts[index] = stored;
    else next.scouts.push(stored);
    next.scouts.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { ok: true, doc: next };
  }
  if (op.type === "scout.delete") {
    const next = structuredClone(base);
    next.scouts = next.scouts.filter((item) => item.id !== op.logId);
    return { ok: true, doc: next };
  }
  if (op.type === "soil.upsert") {
    const reason = soilIssues(base, op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanSoil(op.entry);
    const index = next.soils.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.soils[index] = stored;
    else next.soils.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "soil.delete") {
    const next = structuredClone(base);
    next.soils = next.soils.filter((item) => item.id !== op.entryId);
    return { ok: true, doc: next };
  }
  if (op.type === "fert.upsert") {
    const reason = fertIssues(base, op.entry);
    if (reason) return { ok: false, reason };
    const next = structuredClone(base);
    const stored = cleanFert(op.entry);
    const index = next.fertilizers.findIndex((item) => item.id === stored.id);
    if (index >= 0) next.fertilizers[index] = stored;
    else next.fertilizers.push(stored);
    return { ok: true, doc: next };
  }
  if (op.type === "fert.delete") {
    const next = structuredClone(base);
    next.fertilizers = next.fertilizers.filter((item) => item.id !== op.entryId);
    return { ok: true, doc: next };
  }
  const legacy = op as { type: string; id: string; fieldId: string; baseVersion: number; run?: { id: string; valveId: string; date: string; time: string; hours?: number; note?: string } };
  if (legacy.type === "run.add" && legacy.run) {
    const minutes = Math.round((legacy.run.hours ?? 0) * 60);
    return applyOp(base, {
      id: legacy.id,
      fieldId: legacy.fieldId,
      type: "run.upsert",
      baseVersion: legacy.baseVersion,
      run: {
        id: legacy.run.id,
        valveId: legacy.run.valveId,
        date: legacy.run.date,
        time: legacy.run.time,
        minutes,
        status: "ran",
        note: legacy.run.note ?? "",
      },
    });
  }
  return { ok: false, reason: "Unknown edit." };
}

export function invertOp(op: Op): Op | null {
  if (op.type === "paint") {
    return {
      ...op,
      id: `${op.id}:undo`,
      cells: op.cells.map((cell) => ({ ...cell, state: cell.before, before: cell.state })),
    };
  }
  if (op.type === "edges") {
    return {
      ...op,
      id: `${op.id}:undo`,
      rows: op.rows.map((row) => ({ row: row.row, before: row.after, after: row.before })),
    };
  }
  if (op.type === "varietal.create" && op.cells.length === 0) {
    return {
      id: `${op.id}:undo`,
      fieldId: op.fieldId,
      type: "entity.delete",
      kind: "varietal",
      entityId: op.varietal.id,
      baseVersion: op.baseVersion,
    };
  }
  if (op.type === "assign" || op.type === "valve.create" || op.type === "varietal.create") {
    const target = op.type === "assign" ? op.targetId : op.type === "valve.create" ? op.valve.id : op.varietal.id;
    const kind = op.type === "varietal.create" ? "varietal" : op.type === "assign" ? op.kind : "valve";
    return {
      id: `${op.id}:undo`,
      fieldId: op.fieldId,
      type: "assign",
      kind,
      targetId: target,
      baseVersion: op.baseVersion,
      cells: op.cells.map((cell) => ({ r: cell.r, v: cell.v, before: target })),
    };
  }
  return null;
}

function laborWriteEntry(op: Op): LaborEntry | null {
  if (op.type === "labor.upsert" || op.type === "labor.add" || op.type === "labor.update") return op.entry;
  return null;
}

function putProject(projects: ProjectEntry[], project: ProjectEntry): ProjectEntry[] {
  const rest = projects.filter((item) => item.id !== project.id);
  rest.push(project);
  return rest;
}

function projectError(project: ProjectEntry): string | null {
  if (!project?.id) return "That project is missing an id.";
  const name = project.name?.trim() ?? "";
  if (!name || name.length > 80) return "Name the project in 80 characters or fewer.";
  if (!isLaborCategory(project.category)) return "Pick a category.";
  if (project.targetHours != null && (!Number.isFinite(project.targetHours) || project.targetHours < 0 || project.targetHours > 10000)) {
    return "Target hours must be from 0 to 10,000.";
  }
  return null;
}

function linkLaborProject(doc: FieldDoc, entry: LaborEntry): LaborEntry {
  let projectId = entry.projectId?.trim() || null;
  let projectName = entry.projectName?.trim().slice(0, 80) || null;
  const project = projectId ? (doc.projects ?? []).find((item) => item.id === projectId && !item.deletedAt) : undefined;
  if (projectId && !projectName) projectName = project?.name ?? null;
  const category = project && isLaborCategory(project.category) ? project.category : entry.category;
  return storedLabor({ ...entry, projectId, projectName, category });
}

function applyLaborWrite(base: FieldDoc, entry: LaborEntry): ApplyResult {
  const next = structuredClone(base);
  next.projects = next.projects ?? [];
  const stored = linkLaborProject(next, entry);
  const reason = laborError(next, stored);
  if (reason) return { ok: false, reason };
  const labor = next.labor.filter((item) => item.id !== stored.id);
  labor.push(stored);
  labor.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.task.localeCompare(b.task)));
  next.labor = labor;
  return { ok: true, doc: next };
}

export function laborCategoryOrDateMissing(entry: { category?: string; date?: string } | null | undefined): boolean {
  if (!entry) return true;
  if (!isLaborCategory(entry.category)) return true;
  if (typeof entry.date !== "string" || !isDateOnly(entry.date)) return true;
  return false;
}

function laborError(doc: FieldDoc, entry: LaborEntry): string | null {
  if (!entry?.id || entry.id.length > 80) return "That hours entry is missing an id.";
  if (laborCategoryOrDateMissing(entry)) return "Category and date required";
  const task = entry.task?.trim() ?? "";
  if (!task || task.length > 80) return "Name the task in 80 characters or fewer.";
  if (!Number.isInteger(entry.crew) || entry.crew < 1 || entry.crew > 200) return "Crew size is a whole number from 1 to 200.";
  if ((entry.workers ?? "").length > 200) return "Keep worker names under 200 characters.";
  if ((entry.note ?? "").length > 200) return "Keep the note under 200 characters.";
  if (parseHours(entry.hours) == null) return "Hours must be above 0 through 24.";
  if (entry.varietalId && !doc.varietals.some((item) => item.id === entry.varietalId && !item.deletedAt)) {
    return "That varietal is not on the field.";
  }
  if (entry.valveId && !doc.valves.some((item) => item.id === entry.valveId && !item.deletedAt)) {
    return "That valve is not on the field.";
  }
  return null;
}

function storedLabor(entry: LaborEntry): LaborEntry {
  const category = isLaborCategory(entry.category) ? entry.category : "misc";
  return {
    id: entry.id,
    date: entry.date,
    task: entry.task.trim(),
    crew: entry.crew,
    workers: (entry.workers ?? "").trim(),
    hours: entry.hours,
    category,
    varietalId: entry.varietalId ?? "",
    valveId: category === "irrigation" ? (entry.valveId ?? "") : "",
    projectId: entry.projectId?.trim() || null,
    projectName: entry.projectName?.trim() ? entry.projectName.trim().slice(0, 80) : null,
    note: (entry.note ?? "").trim().slice(0, 200),
    userId: entry.userId || "",
    savedBy: (entry.savedBy ?? "").trim().slice(0, 80),
    deviceId: (entry.deviceId ?? "").slice(0, 80),
    deviceLabel: (entry.deviceLabel ?? "").trim().slice(0, 80),
    updatedAt: entry.updatedAt || "",
    deletedAt: entry.deletedAt || null,
  };
}

function sprayError(doc: FieldDoc, spray: Spray): string | null {
  if (!spray?.id || spray.id.length > 80) return "That spray is missing an id.";
  if (!isDateOnly(spray.date)) return "Pick a real date.";
  if (spray.time && !isTimeHM(spray.time)) return "Pick a real time.";
  const product = spray.product?.trim() ?? "";
  if (!product || product.length > 80) return "Name the product in 80 characters or fewer.";
  if ((spray.target ?? "").length > 80) return "Keep the target under 80 characters.";
  if ((spray.note ?? "").length > 200) return "Keep the note under 200 characters.";
  if ((spray.epa ?? "").length > 40) return "Keep the EPA number under 40 characters.";
  if ((spray.rate ?? "").length > 40) return "Keep the rate under 40 characters.";
  if ((spray.applicator ?? "").length > 80) return "Keep the applicator under 80 characters.";
  if (spray.volumeGal != null && (!Number.isFinite(spray.volumeGal) || spray.volumeGal < 0 || spray.volumeGal > 100000)) {
    return "Volume is gallons from 0 to 100,000, or blank.";
  }
  if (spray.windMph != null && (!Number.isFinite(spray.windMph) || spray.windMph < 0 || spray.windMph > 100)) {
    return "Wind is miles per hour from 0 to 100, or blank.";
  }
  if (spray.tempF != null && (!Number.isFinite(spray.tempF) || spray.tempF < -40 || spray.tempF > 140)) {
    return "Temperature is Fahrenheit from -40 to 140, or blank.";
  }
  if (!Number.isInteger(spray.phiDays) || spray.phiDays < 0 || spray.phiDays > 120) return "PHI is whole days from 0 to 120.";
  if (!Number.isInteger(spray.reiHours) || spray.reiHours < 0 || spray.reiHours > 720) return "REI is whole hours from 0 to 720.";
  if (spray.varietalId && !doc.varietals.some((item) => item.id === spray.varietalId && !item.deletedAt)) {
    return "That varietal is not on the field.";
  }
  return null;
}

function assignIds(
  doc: FieldDoc,
  kind: "valve" | "varietal",
  targetId: string,
  cells: { r: number; v: number }[],
): ApplyResult {
  if (cells.length === 0) return { ok: false, reason: "Select vines before grouping them." };
  const ids = kind === "valve" ? doc.valveIds : doc.varietalIds;
  const seen = new Set<string>();
  for (const cell of cells) {
    if (!inGrid(doc, cell.r, cell.v)) return { ok: false, reason: "A selected vine is off the map." };
    const key = cellKey(cell.r, cell.v);
    if (seen.has(key)) return { ok: false, reason: "The same vine is selected twice." };
    seen.add(key);
    ids[cellIndex(doc.vinesPerRow, cell.r, cell.v)] = targetId;
  }
  return { ok: true, doc };
}

function inGrid(doc: FieldDoc, row: number, vine: number): boolean {
  return Number.isInteger(row) && Number.isInteger(vine) && row >= 1 && vine >= 1 && row <= doc.rows && vine <= doc.vinesPerRow;
}

function isState(value: string): boolean {
  return value === "live" || value === "dead" || value === "baby" || value === "vacant" || value === "black";
}

function isMapColor(color: string): boolean {
  return (MAP_COLORS as readonly string[]).includes(color);
}

function nameTaken(valves: Valve[], name: string, exceptId: string): boolean {
  const key = name.trim().toLowerCase();
  return valves.some((valve) => !valve.deletedAt && valve.id !== exceptId && valve.name.trim().toLowerCase() === key);
}

function validSettings(row: ValveSettings): string | null {
  if (!row || !Number.isFinite(row.emitters) || row.emitters <= 0 || row.emitters > 100) {
    return "Emitters per vine must be above 0 and at most 100.";
  }
  if (!Number.isFinite(row.gph) || row.gph <= 0 || row.gph > 1000) {
    return "Emitter flow must be above 0 and at most 1000 gal/hr.";
  }
  if (!isDateOnly(row.from)) return "Settings need a real start date.";
  return null;
}

function validRun(doc: FieldDoc, run: WaterRun): string | null {
  if (!run?.id) return "That run is missing an id.";
  if (!isDateOnly(run.date)) return "Pick a real date.";
  if (!isTimeHM(run.time)) return "Pick a real time.";
  if (!Number.isInteger(run.minutes) || run.minutes < 1 || run.minutes > 1440) {
    return "Minutes must be a whole number from 1 to 1440.";
  }
  if (run.status !== "ran" && run.status !== "skipped") return "A run is either ran or skipped.";
  if ((run.note ?? "").length > 200) return "Keep the note under 200 characters.";
  const valve = doc.valves.find((item) => item.id === run.valveId);
  if (!valve) return "Water needs a valve.";
  const existing = doc.runs.some((item) => item.id === run.id);
  if (!existing && valve.deletedAt) return "That valve was removed. Past runs stay, but new ones do not.";
  return null;
}

function cleanRun(run: WaterRun): WaterRun {
  return {
    id: run.id,
    valveId: run.valveId,
    date: run.date,
    time: run.time,
    minutes: run.minutes,
    status: run.status === "skipped" ? "skipped" : "ran",
    note: run.note.trim(),
  };
}

function validSchedule(doc: FieldDoc, schedule: Schedule): string | null {
  if (!schedule?.id) return "That schedule is missing an id.";
  if (!Number.isInteger(schedule.monthFrom) || schedule.monthFrom < 1 || schedule.monthFrom > 12) {
    return "The first month must be 1 to 12.";
  }
  if (!Number.isInteger(schedule.monthTo) || schedule.monthTo < 1 || schedule.monthTo > 12) {
    return "The last month must be 1 to 12.";
  }
  if (schedule.mode !== "weekdays" && schedule.mode !== "every") return "Pick weekdays or every N days.";
  if (schedule.mode === "weekdays") {
    if (!Array.isArray(schedule.weekdays) || schedule.weekdays.length === 0) return "Pick at least one day.";
    if (schedule.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return "A weekday is out of range.";
  } else if (!Number.isInteger(schedule.everyN) || schedule.everyN < 1 || schedule.everyN > 60) {
    return "Every N days must be a whole number from 1 to 60.";
  } else if (!isDateOnly(schedule.anchor)) return "Every-N schedules need an anchor date.";
  if (!isTimeHM(schedule.startTime)) return "Pick a real start time.";
  if (!Number.isInteger(schedule.minutes) || schedule.minutes < 1 || schedule.minutes > 1440) {
    return "Minutes must be a whole number from 1 to 1440.";
  }
  if ((schedule.reason ?? "").length > 200) return "Keep the reason under 200 characters.";
  if (typeof schedule.active !== "boolean") return "A schedule is either on or off.";
  const valve = doc.valves.find((item) => item.id === schedule.valveId);
  if (!valve) return "That schedule needs a valve.";
  const existing = doc.schedules.some((item) => item.id === schedule.id);
  if (!existing && valve.deletedAt) return "That valve was removed.";
  return null;
}

function cleanSchedule(schedule: Schedule): Schedule {
  const weekdays = [...new Set(schedule.weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((a, b) => a - b);
  return {
    id: schedule.id,
    valveId: schedule.valveId,
    monthFrom: schedule.monthFrom,
    monthTo: schedule.monthTo,
    mode: schedule.mode,
    weekdays,
    everyN: schedule.mode === "every" ? schedule.everyN : 1,
    anchor: schedule.mode === "every" ? schedule.anchor : schedule.anchor || "1970-01-01",
    startTime: schedule.startTime,
    minutes: schedule.minutes,
    active: schedule.active,
    reason: schedule.reason.trim(),
  };
}

function validMaint(doc: FieldDoc, entry: MaintEntry): string | null {
  if (!entry?.id) return "That note is missing an id.";
  if (!isDateOnly(entry.date)) return "Pick a real date.";
  if (entry.kind !== "emitter" && entry.kind !== "line") return "Maintenance is an emitter or a line.";
  if ((entry.note ?? "").trim().length === 0 || entry.note.length > 200) return "Write a note, under 200 characters.";
  const valve = doc.valves.find((item) => item.id === entry.valveId);
  if (!valve) return "Maintenance needs a valve.";
  if (valve.deletedAt) return "That valve was removed.";
  return null;
}

const KC_KEYS = ["dormant", "bud", "shoot", "bloom", "veraison", "ripening", "post"] as const;

function validPrefs(prefs: WaterPrefs): string | null {
  if (!prefs) return "Water settings are missing.";
  if (!Number.isFinite(prefs.efficiency) || prefs.efficiency < 0.05 || prefs.efficiency > 1) {
    return "Efficiency must be from 0.05 to 1.";
  }
  if (!Number.isFinite(prefs.rainIn) || prefs.rainIn < 0 || prefs.rainIn > 5) {
    return "Rain threshold must be from 0 to 5 inches.";
  }
  if (prefs.canopyPct != null && (!Number.isFinite(prefs.canopyPct) || prefs.canopyPct < 0 || prefs.canopyPct > 100)) {
    return "Canopy shade must be from 0 to 100 percent.";
  }
  for (const key of KC_KEYS) {
    const value = prefs.kc?.[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1.5) {
      return "Crop coefficients must be from 0 to 1.5.";
    }
  }
  return null;
}

function unique(keys: string[]): string[] {
  return [...new Set(keys)].sort();
}

/** Cells another phone changed that this phone did not touch. */
export function foreignCells(remote: readonly string[], localTouched: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const cell of remote) {
    if (localTouched.has(cell) || seen.has(cell)) continue;
    seen.add(cell);
    out.push(cell);
  }
  return out;
}

export function shouldPause(
  remote: { cells: readonly string[]; structural: boolean },
  local: { cells: readonly string[]; structural: boolean; pending: boolean },
): boolean {
  if (!local.pending) return false;
  if (remote.structural || local.structural) return remote.structural || remote.cells.length > 0;
  return foreignCells(remote.cells, new Set(local.cells)).length > 0;
}

export function queueTouchKeys(fieldId: string, cells: readonly string[]): string[] {
  return cells.map((cell) => `${fieldId}|${cell}`);
}

export function replay(
  base: FieldDoc | null,
  ops: readonly Op[],
): { doc: FieldDoc | null; failed: { op: Op; reason: string } | null } {
  let doc = base ? structuredClone(base) : null;
  for (const op of ops) {
    const result = applyOp(doc, op);
    if (!result.ok) return { doc, failed: { op, reason: result.reason } };
    doc = result.doc;
    doc.version = base ? base.version : 0;
  }
  return { doc, failed: null };
}

export const BATCH_MAX = 50;

/** Keep a cell only when this phone's mark is at least as new as the one already stored. */
export function applyPaintNewest(
  doc: FieldDoc,
  op: Extract<Op, { type: "paint" }>,
  revs: ReadonlyMap<string, string>,
): { doc: FieldDoc; skipped: string[]; kept: Extract<Op, { type: "paint" }>["cells"] } {
  const at = op.at && !Number.isNaN(Date.parse(op.at)) ? Date.parse(op.at) : Date.now();
  const next = structuredClone(doc);
  const skipped: string[] = [];
  const kept: typeof op.cells = [];
  for (const cell of op.cells) {
    const key = cellKey(cell.r, cell.v);
    const prev = revs.get(key);
    const prevMs = prev ? Date.parse(prev) : Number.NaN;
    if (Number.isFinite(prevMs) && prevMs > at) {
      skipped.push(key);
      continue;
    }
    if (!inGrid(next, cell.r, cell.v) || !isState(cell.state)) {
      skipped.push(key);
      continue;
    }
    next.states[cellIndex(next.vinesPerRow, cell.r, cell.v)] = cell.state;
    kept.push(cell);
  }
  return { doc: next, skipped, kept };
}

export function nextBackoffMs(attempt: number): number {
  const steps = [2000, 5000, 15000, 60000];
  const index = Math.min(Math.max(0, attempt), steps.length - 1);
  return steps[index];
}
