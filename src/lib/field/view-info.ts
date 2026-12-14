import { countCells, percentOf } from "./math.ts";
import type { CellState, FieldDoc } from "./types.ts";
import { tx, activeLocale } from "../../i18n/runtime.ts";

const CLASSES: { state: CellState; pick: "live" | "dead" | "young" | "stunted" | "empty"; base: "vines" | "spaces" }[] = [
  { state: "live", pick: "live", base: "vines" },
  { state: "dead", pick: "dead", base: "vines" },
  { state: "baby", pick: "young", base: "vines" },
  { state: "stunted", pick: "stunted", base: "vines" },
  { state: "vacant", pick: "empty", base: "spaces" },
];

export type ViewInfoRow = {
  state: CellState;
  label: string;
  count: number;
  percent: string;
  muted: boolean;
};

/** Class rows for the View > Info card. Counts are countCells. Zero rows stay. */
export function viewInfoModel(
  doc: Pick<FieldDoc, "rows" | "vinesPerRow" | "edges" | "states">,
  keys: readonly string[],
  labels: Record<CellState, string>,
): { boxed: boolean; title: string; rows: ViewInfoRow[] } {
  const boxed = keys.length > 0;
  const c = countCells(doc, boxed ? keys : undefined);
  const rows: ViewInfoRow[] = CLASSES.map((row) => {
    const count = c[row.pick];
    const base = row.base === "vines" ? c.vines : c.spaces;
    return { state: row.state, label: labels[row.state], count, percent: `${percentOf(count, base)}%`, muted: false };
  });
  if (c.black > 0 || c.outside > 0) {
    rows.push({
      state: "black",
      label: labels.black,
      count: c.black + c.outside,
      percent: "—",
      muted: true,
    });
  }
  return {
    boxed,
    title: `${boxed ? tx("Box") : tx("Whole field")} · ${c.spaces.toLocaleString(activeLocale().intl)} ${tx("spaces")}`,
    rows,
  };
}
