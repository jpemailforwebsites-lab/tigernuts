import type { WeatherWarn } from "./warn.ts";

export const CELL_STATES = ["live", "dead", "baby", "vacant", "black"] as const;
export type CellState = (typeof CELL_STATES)[number];

export type Edge = {
  start: number;
  end: number;
  startLocked: boolean;
  endLocked: boolean;
};

/** Trellis T posts for one field. Optional on the doc: absent = show, every 4, primary on. */
export type PostSettings = { show: boolean; every: number; primary: boolean };

export type WireGauge = "14" | "12.5";
/** Free-text labels for the build list. No effect on counts. */
export type BuildLabels = { endPost: string; linePost: string; arm: string; bolt: string; stake: string; tube: string };
/** Box build list settings for one field. Optional on the doc: absent = BUILD_DEFAULTS (build.ts). All lengths in ft. */
export type BuildSettings = {
  endGap: number;
  tail: number;
  arms: number;
  topGauge: WireGauge;
  wrap: number;
  bracing: "anchor" | "hbrace";
  anchorH: number;
  anchorD: number;
  anchorGauge: WireGauge;
  roll125: number | null;
  roll14: number | null;
  wireWaste: number;
  polyWaste: number;
  stapleWaste: number;
  polyTail: number;
  headerEnd: "start" | "end";
  stakes: boolean;
  tubes: boolean;
  labels: BuildLabels;
  /** Run from the box header to each valve, ft, by valve id. Missing = not set. */
  runFt: Record<string, number>;
};

export type ValveSettings = {
  emitters: number;
  gph: number;
  from: string;
};

export type Valve = {
  id: string;
  name: string;
  color: string;
  notes: string;
  deletedAt: string | null;
  settings: ValveSettings[];
  /** Emitters per vine that are capped or off. Dead vines still count. */
  cappedEmitters?: number;
};

export type BerryColor = "red" | "white";
export type GrapeUse = "wine" | "table";
export type WineStyle = "still" | "sparkling";

/** Editable pick band. Sparkling base leaves pH empty until someone types it. */
export type RipenessTargets = {
  brixLo: number;
  brixHi: number;
  phLo: number | null;
  phHi: number | null;
  taLo: number | null;
  taHi: number | null;
};

export type Varietal = {
  id: string;
  name: string;
  /** Map swatch. Not the berry color. */
  color: string;
  berry: BerryColor;
  use: GrapeUse;
  style: WineStyle;
  clone: string;
  rootstock: string;
  yearPlanted: number | null;
  trellis: string;
  notes: string;
  deletedAt: string | null;
  targets: RipenessTargets;
  /** Stage Kc overrides. Missing keys use the field water book. */
  kc: Partial<Record<KcKey, number>>;
  /** Drippers per vine. Empty uses the valve setting. */
  emitters?: number;
  /** Gallons per hour from one dripper. Empty uses the valve setting. */
  gph?: number;
  /** MM-DD. Empty means no window. Never filled with August–October. */
  harvestFrom: string;
  harvestTo: string;
  /** Set by hand, or after the last pick once the harvest window has ended. */
  harvestComplete?: boolean;
};

export const PHENO_KINDS = ["budbreak", "bloom", "set", "veraison", "harvest"] as const;
export type PhenoKind = (typeof PHENO_KINDS)[number];

export type PhenoEntry = {
  id: string;
  varietalId: string;
  kind: PhenoKind;
  date: string;
  note: string;
};

/** Brix is stored as tenths (234 = 23.4). Range 0–40. */
export type RipenessSample = {
  id: string;
  date: string;
  /** Empty means a block sample, not a varietal. */
  varietalId: string;
  brixTenths: number;
  ph: number | null;
  ta: number | null;
  berries: number | null;
  method: string;
};

export type HarvestRecord = {
  id: string;
  date: string;
  /** Empty means the whole block. */
  varietalId: string;
  tons: number;
  /** Planted acres and vines at the time of the record. */
  plantedAcres: number;
  plantedVines: number;
};

export const LOG_KINDS = ["watch", "disease", "frost", "replant", "event"] as const;
export type LogKind = (typeof LOG_KINDS)[number];

export const PESTS = [
  ["powdery", "Powdery mildew"],
  ["downy", "Downy mildew"],
  ["botrytis", "Botrytis/sour rot"],
  ["root-rot", "Texas root rot"],
  ["pierces", "Pierce's disease"],
  ["leafroll", "Leafroll"],
  ["red-blotch", "Red blotch"],
  ["nematode", "Root-knot nematode"],
  ["phylloxera", "Phylloxera"],
  ["mealybug", "Mealybug"],
  ["leafhopper", "Leafhopper"],
  ["mites", "Spider mites"],
  ["birds", "Birds"],
  ["deer", "Deer/javelina"],
  ["other", "Other"],
] as const;

export type PestId = (typeof PESTS)[number][0];

export type ScoutLog = {
  id: string;
  kind: LogKind;
  date: string;
  scope: "field" | "varietal" | "valve" | "vines";
  varietalId: string;
  valveId: string;
  cells: { r: number; v: number }[];
  note: string;
  photos: string[];
  pest: string;
  pestOther: string;
  severityMode: "percent" | "scale" | "";
  incidencePct: number | null;
  severityPct: number | null;
  /** 0 none, 1 trace, 2 light, 3 moderate, 4 severe. */
  scale: number | null;
  replant: "needed" | "done" | "";
  /** Optional v2 issue fields. Older logs omit them. */
  title?: string;
  category?: LaborCategory;
  severity?: IssueSeverity;
  rowNum?: number | null;
  vineNum?: number | null;
  resolvedAt?: string | null;
  projectId?: string | null;
};

export type SoilEntry = {
  id: string;
  date: string;
  kind: "soil" | "petiole";
  varietalId: string;
  lab: string;
  note: string;
  /** LOG-TRACE-2. Set only on a test log: the SoilReading.id in fv.soil.v1. Entry id is "test-" + testId. */
  testId?: string;
  /** reading.test, such as "kit", "nitrate", "ai-photo", "lab". */
  test?: string;
  /** Lab, Kit, Meter, AI or Theory. */
  method?: string;
  element?: NutrientKey;
  /** Reading value at log time, unitless like the reading. */
  value?: number;
  /** Soil side moves the Soil budget; plant side moves Foliar. */
  route?: "soil" | "foliar";
  /** Cap multiplier before and after the reading. Read only. */
  capBefore?: number;
  capAfter?: number;
};

/** Record only. The app does not turn this into a nutrient plan. */
export type NutrientKey = "N" | "P" | "K" | "Ca" | "Mg" | "S" | "Zn" | "B" | "Mn" | "Fe" | "Cu";
/** Foliar grams or soil pounds. Older rows omit it. */
export type NutrientVector = Partial<Record<NutrientKey, number>>;

export const NUTRIENT_KEYS: NutrientKey[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];

export function cleanNutrientVector(raw: unknown): NutrientVector | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: NutrientVector = {};
  let any = false;
  for (const key of NUTRIENT_KEYS) {
    const value = Number((raw as Record<string, unknown>)[key]);
    if (!Number.isFinite(value) || value <= 0) continue;
    out[key] = Math.round(value * 1000) / 1000;
    any = true;
  }
  return any ? out : undefined;
}

export function cleanBottleMeta(raw: { bottleId?: unknown; bottleName?: unknown; containers?: unknown }): {
  bottleId?: string;
  bottleName?: string;
  containers?: number;
} {
  const bottleId = typeof raw.bottleId === "string" ? raw.bottleId.trim().slice(0, 80) : "";
  const bottleName = typeof raw.bottleName === "string" ? raw.bottleName.trim().slice(0, 80) : "";
  const containers = typeof raw.containers === "number" && Number.isFinite(raw.containers) && raw.containers > 0
    ? Math.round(Math.min(100000, raw.containers) * 1000) / 1000
    : 0;
  return {
    ...(bottleId ? { bottleId } : {}),
    ...(bottleName ? { bottleName } : {}),
    ...(containers ? { containers } : {}),
  };
}

export type FertilizerEntry = {
  id: string;
  date: string;
  product: string;
  /** Pounds of nitrogen per acre, as written on the bag or the note. */
  lbNPerAcre: number;
  varietalId: string;
  note: string;
  /** Soil pounds by element. */
  nutrients?: NutrientVector;
  bottleId?: string;
  bottleName?: string;
  containers?: number;
};

export type WaterRun = {
  id: string;
  valveId: string;
  date: string;
  time: string;
  minutes: number;
  status: "ran" | "skipped";
  note: string;
};

export type Schedule = {
  id: string;
  valveId: string;
  monthFrom: number;
  monthTo: number;
  mode: "weekdays" | "every";
  weekdays: number[];
  everyN: number;
  anchor: string;
  startTime: string;
  minutes: number;
  active: boolean;
  reason: string;
};

export type MaintEntry = {
  id: string;
  valveId: string;
  date: string;
  kind: "emitter" | "line";
  note: string;
};

/** Hours only. No pay, overtime, or cost. */
export const LABOR_CATEGORIES = ["field", "canopy", "irrigation", "fertilizer", "pest", "plant", "harvest", "misc"] as const;
export type LaborCategory = (typeof LABOR_CATEGORIES)[number];
export type IssueSeverity = "urgent" | "watch" | "low";
export const LABOR_LABEL: Record<LaborCategory, string> = {
  field: "Field",
  canopy: "Canopy",
  irrigation: "Irrigation",
  fertilizer: "Fertilizer",
  pest: "Pest",
  plant: "Plant",
  harvest: "Harvest",
  misc: "Misc",
};

export type LaborEntry = {
  id: string;
  date: string;
  task: string;
  crew: number;
  workers: string;
  hours: number;
  /** Missing on older rows. Treated as Misc. */
  category?: LaborCategory;
  /** Empty means the whole field. */
  varietalId?: string;
  /** Set when the category is irrigation. The line stays on this field. */
  valveId?: string;
  projectId?: string | null;
  projectName?: string | null;
  note?: string;
  userId?: string;
  savedBy?: string;
  /** Browser that saved this line. Not a person. */
  deviceId?: string;
  deviceLabel?: string;
  updatedAt?: string;
  deletedAt?: string | null;
};

export type ProjectStatus = "draft" | "active" | "done";

export type ProjectEntry = {
  id: string;
  name: string;
  category: LaborCategory;
  targetHours?: number | null;
  varietalId?: string | null;
  valveId?: string | null;
  notes?: string;
  status: ProjectStatus;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  /** YYYY-MM-DD. Optional. */
  startDate?: string | null;
  dueDate?: string | null;
  /** Names only. Not a crew roster. */
  people?: string[];
};

/** A spray. PHI and REI ends are derived, not typed in. */
export type Spray = {
  id: string;
  date: string;
  /** Local HH:MM. Empty is treated as 06:00. */
  time: string;
  product: string;
  target: string;
  /** Pre-harvest interval, whole days, 0–120. */
  phiDays: number;
  /** Restricted-entry interval, whole hours, 0–720. */
  reiHours: number;
  varietalId: string;
  note: string;
  /** EPA registration number. Empty if the label has none. */
  epa?: string;
  /** Rate per acre, with the unit in the text, such as "2 lb/ac". */
  rate?: string;
  /** Mix volume in gallons. Null if it was not written down. */
  volumeGal?: number | null;
  windMph?: number | null;
  tempF?: number | null;
  applicator?: string;
  /** Nearby 2,4-D. Combined with wind for the drift warning. */
  nearby24d?: boolean;
  /** Vines the spray covered. Empty uses the varietal, or the whole field. */
  cells?: { r: number; v: number }[];
  /** Foliar grams by element. */
  nutrients?: NutrientVector;
  bottleId?: string;
  bottleName?: string;
  containers?: number;
};

export type KcKey = "dormant" | "bud" | "shoot" | "bloom" | "veraison" | "ripening" | "post";

export type WaterPrefs = {
  efficiency: number;
  rainIn: number;
  /** When false, the rain-skip suggestion stays hidden. */
  rainSkip: boolean;
  canopyPct: number | null;
  kc: Record<KcKey, number>;
};

export const DEFAULT_WATER: WaterPrefs = {
  efficiency: 0.9,
  rainIn: 0.25,
  rainSkip: true,
  canopyPct: null,
  kc: {
    dormant: 0.15,
    bud: 0.25,
    shoot: 0.4,
    bloom: 0.6,
    veraison: 0.75,
    ripening: 0.65,
    post: 0.35,
  },
};

/** THE only drip default (no valve, or a valve with no settings): 2 x 1.0 gph = New valve form preset and every valve today. */
export const DEFAULT_DRIP: ValveSettings = { emitters: 2, gph: 1, from: "1970-01-01" };

export type WeatherStage = "bud" | "shoot" | "season" | "fall" | "winter";
export type StageMode = "auto" | WeatherStage;
export type GddMode = "apr1" | "jan1" | "biofix";

export type AlertThresholds = {
  frostWarnF: number;
  frostShootF: number;
  frostBudF: number;
  fallEndF: number;
  hardFreezeF: number;
  winterHighF: number;
  winterLowF: number;
  heatSunburnF: number;
  heatShutdownF: number;
  rainIn: number;
  rainChancePct: number;
  monsoonRhPct: number;
};

export const DEFAULT_THRESHOLDS: AlertThresholds = {
  frostWarnF: 34,
  frostShootF: 30,
  frostBudF: 28,
  fallEndF: 32,
  hardFreezeF: 28,
  winterHighF: 5,
  winterLowF: 0,
  heatSunburnF: 100,
  heatShutdownF: 110,
  rainIn: 0.05,
  rainChancePct: 30,
  monsoonRhPct: 50,
};

/** On-farm readings. Null means "no gauge value" and the grid number stands. */
export type ManualWeather = {
  date: string;
  rainIn: number | null;
  lowF: number | null;
  hail: boolean;
  windMph: number | null;
  note: string;
};

export type FrostNote = {
  id: string;
  date: string;
  note: string;
};

export type WeatherBook = {
  gddMode: GddMode;
  gddModified: boolean;
  budBreak: string | null;
  stageMode: StageMode;
  thresholds: AlertThresholds;
  manuals: ManualWeather[];
  frostNotes: FrostNote[];
  /** Editable site note. Computed Winkler region still comes from degree days. */
  winklerContext: string;
};

export const DEFAULT_WEATHER_BOOK: WeatherBook = {
  gddMode: "apr1",
  gddModified: false,
  budBreak: null,
  stageMode: "auto",
  thresholds: { ...DEFAULT_THRESHOLDS },
  manuals: [],
  frostNotes: [],
  winklerContext: "",
};

export type WeatherPoint =
  | { kind: "grid" }
  | { kind: "azmet"; id: string }
  | { kind: "asos"; id: string; name: string; lat: number; lon: number };

/** Canonical units are feet, acres, gallons, and Fahrenheit. */
export type FieldDoc = {
  id: string;
  name: string;
  rows: number;
  vinesPerRow: number;
  vineFt: number;
  rowFt: number;
  headlandFt: number;
  acresOverride: number | null;
  lat: number | null;
  lon: number | null;
  /** Feet. Null until the vineyard's elevation is known. */
  elevationFt: number | null;
  weatherZip: string | null;
  /** IANA zone from the vineyard location. Empty uses the book setting. */
  timezone: string;
  /** Vineyard or property name. Empty groups the field as Unnamed vineyard. */
  property?: string;
  version: number;
  deletedAt: string | null;
  /** Set when trash is emptied. The row stays, with deleted_at. */
  purgedAt?: string | null;
  /** Hidden from Data > Fields. The map still lists it. */
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  /** Cell key "row:vine" to the name of the person who last marked it. */
  markSavedBy?: Record<string, string>;
  /** Cell key "row:vine" to the device label that last marked it. */
  markDevice?: Record<string, string>;
  edges: Edge[];
  /** Trellis T posts. Optional. Absent = defaults (see posts.ts). */
  posts?: PostSettings;
  /** Box build list settings. Optional. Absent = defaults (see build.ts). */
  build?: BuildSettings;
  states: CellState[];
  valveIds: string[];
  varietalIds: string[];
  valves: Valve[];
  varietals: Varietal[];
  phenology: PhenoEntry[];
  ripeness: RipenessSample[];
  harvests: HarvestRecord[];
  scouts: ScoutLog[];
  soils: SoilEntry[];
  fertilizers: FertilizerEntry[];
  runs: WaterRun[];
  schedules: Schedule[];
  maintenance: MaintEntry[];
  labor: LaborEntry[];
  /** Multi-day work such as Nets or Pruning. Missing on older books. */
  projects?: ProjectEntry[];
  sprays: Spray[];
  water: WaterPrefs;
  weatherPoint: WeatherPoint;
  weatherBook: WeatherBook;
  /** Weather warning prefs. Optional. Absent = normal, all hazards on, site defaults. */
  weatherWarn?: WeatherWarn;
};

export type BookRole = "admin" | "editor" | "viewer";

export const BOOK_ROLES: BookRole[] = ["viewer", "editor", "admin"];

export type AreaUnit = "acres" | "ha";
export type VolumeUnit = "gal" | "L";
export type TempUnit = "F" | "C";
export type LengthUnit = "ft" | "m";

export type BookSettings = {
  timezone: string;
  areaUnit: AreaUnit;
  volumeUnit: VolumeUnit;
  tempUnit: TempUnit;
  lengthUnit: LengthUnit;
  waterSeasonStart: string;
  laborSeasonStart: string;
  headlandFt: number;
};

export const DEFAULT_SETTINGS: BookSettings = {
  timezone: "America/Phoenix",
  areaUnit: "acres",
  volumeUnit: "gal",
  tempUnit: "F",
  lengthUnit: "ft",
  waterSeasonStart: "01-01",
  laborSeasonStart: "01-01",
  headlandFt: 12,
};

export const TIMEZONES = [
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Boise",
  "Europe/Paris",
  "Australia/Adelaide",
  "Pacific/Auckland",
  "UTC",
] as const;

/** Categorical outlines for valves and varietals. Mirrors --cat-1..8. */
export const CAT_COLORS = [
  "#3BB2CD",
  "#DD59CE",
  "#E0B84C",
  "#9A7BE0",
  "#E0873A",
  "#5AA2F0",
  "#A5D05A",
  "#F07A7A",
] as const;

export const MAP_COLORS = [
  "#7d9a78",
  "#6a8f8a",
  "#8a7560",
  "#6e7f99",
  "#8d6d78",
  "#6f8a55",
  "#9a8560",
  "#5f7d6a",
  ...CAT_COLORS,
] as const;

export type CellRef = { r: number; v: number };

export type PaintCell = CellRef & { state: CellState; before: CellState };
export type AssignCell = CellRef & { before: string };
export type EdgeChange = { row: number; before: Edge; after: Edge };

export type MetaPatch = {
  name?: string;
  vineFt?: number;
  rowFt?: number;
  headlandFt?: number;
  acresOverride?: number | null;
  lat?: number | null;
  lon?: number | null;
  elevationFt?: number | null;
  weatherZip?: string | null;
  timezone?: string;
  property?: string;
  archivedAt?: string | null;
};

type OpBody =
  | { id: string; fieldId: string; type: "field.create"; doc: FieldDoc; baseVersion: number }
  | { id: string; fieldId: string; type: "field.meta"; patch: MetaPatch; baseVersion: number }
  | { id: string; fieldId: string; type: "field.posts"; posts: PostSettings; baseVersion: number }
  | { id: string; fieldId: string; type: "field.build"; build: BuildSettings; baseVersion: number }
  | { id: string; fieldId: string; type: "field.delete"; baseVersion: number }
  | { id: string; fieldId: string; type: "field.purge"; baseVersion: number }
  | { id: string; fieldId: string; type: "field.restore"; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "field.expand";
      top: number;
      bottom: number;
      start: number;
      end: number;
      baseVersion: number;
    }
  | { id: string; fieldId: string; type: "field.replace"; doc: FieldDoc; baseVersion: number }
  | { id: string; fieldId: string; type: "paint"; cells: PaintCell[]; baseVersion: number; at?: string; clientId?: string; savedBy?: string }
  | { id: string; fieldId: string; type: "edges"; rows: EdgeChange[]; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "valve.create";
      valve: Valve;
      cells: AssignCell[];
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "varietal.create";
      varietal: Varietal;
      cells: AssignCell[];
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "assign";
      kind: "valve" | "varietal";
      targetId: string;
      cells: AssignCell[];
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "entity.delete";
      kind: "valve" | "varietal";
      entityId: string;
      baseVersion: number;
    }
  | {
      id: string;
      fieldId: string;
      type: "valve.patch";
      valveId: string;
      name?: string;
      color?: string;
      notes?: string;
      settings?: ValveSettings;
      cappedEmitters?: number;
      baseVersion: number;
    }
  | { id: string; fieldId: string; type: "run.upsert"; run: WaterRun; baseVersion: number }
  | { id: string; fieldId: string; type: "run.delete"; runId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "schedule.upsert"; schedule: Schedule; baseVersion: number }
  | { id: string; fieldId: string; type: "schedule.delete"; scheduleId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "maint.add"; entry: MaintEntry; baseVersion: number }
  | { id: string; fieldId: string; type: "maint.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "labor.upsert"; entry: LaborEntry; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "labor.add"; entry: LaborEntry; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "labor.update"; entry: LaborEntry; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "labor.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "labor.bulkAdd"; entries: LaborEntry[]; projects?: ProjectEntry[]; baseVersion: number; at?: string; clientId?: string }
  | { id: string; fieldId: string; type: "project.upsert"; project: ProjectEntry; baseVersion: number; at?: string }
  | { id: string; fieldId: string; type: "project.add"; project: ProjectEntry; baseVersion: number; at?: string }
  | { id: string; fieldId: string; type: "project.update"; project: ProjectEntry; baseVersion: number; at?: string }
  | { id: string; fieldId: string; type: "project.delete"; projectId: string; baseVersion: number; at?: string }
  | { id: string; fieldId: string; type: "spray.upsert"; spray: Spray; baseVersion: number }
  | { id: string; fieldId: string; type: "spray.delete"; sprayId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "water.prefs"; prefs: WaterPrefs; baseVersion: number }
  | {
      id: string;
      fieldId: string;
      type: "weather.prefs";
      gddMode: GddMode;
      gddModified: boolean;
      budBreak: string | null;
      stageMode: StageMode;
      thresholds: AlertThresholds;
      winklerContext?: string;
      baseVersion: number;
    }
  | { id: string; fieldId: string; type: "weather.manual"; entry: ManualWeather; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.manual.delete"; date: string; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.frost"; note: FrostNote; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.point"; point: WeatherPoint; baseVersion: number }
  | { id: string; fieldId: string; type: "weather.warn"; warn: WeatherWarn; baseVersion: number }
  | { id: string; fieldId: string; type: "varietal.patch"; varietal: Varietal; baseVersion: number }
  | { id: string; fieldId: string; type: "pheno.upsert"; entry: PhenoEntry; baseVersion: number }
  | { id: string; fieldId: string; type: "pheno.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "ripeness.upsert"; sample: RipenessSample; baseVersion: number }
  | { id: string; fieldId: string; type: "ripeness.delete"; sampleId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "harvest.upsert"; record: HarvestRecord; baseVersion: number }
  | { id: string; fieldId: string; type: "harvest.delete"; recordId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "scout.upsert"; log: ScoutLog; baseVersion: number }
  | { id: string; fieldId: string; type: "scout.delete"; logId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "soil.upsert"; entry: SoilEntry; baseVersion: number }
  | { id: string; fieldId: string; type: "soil.delete"; entryId: string; baseVersion: number }
  | { id: string; fieldId: string; type: "fert.upsert"; entry: FertilizerEntry; baseVersion: number }
  | { id: string; fieldId: string; type: "fert.delete"; entryId: string; baseVersion: number };

export type ProofKind =
  | "mark"
  | "box_mark"
  | "clear"
  | "undo"
  | "labor_add"
  | "labor_edit"
  | "labor_delete"
  | "field_create"
  | "field_edit"
  | "import"
  | "export";

export type Op = OpBody & {
  deviceId?: string;
  deviceLabel?: string;
  via?: "online" | "outbox_replay";
  /** Set when this edit was saved while the phone could not reach the server. */
  replay?: boolean;
  queuedAt?: string;
  proofKind?: ProofKind;
};

export type SyncStatus = "view" | "local" | "offline" | "pending" | "live";
