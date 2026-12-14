import { t } from "../../i18n/runtime.ts";
import type { MessageKey } from "../../i18n/en.ts";
import type { CellState } from "./types.ts";

/** English display strings. Locked so Weak stays Weak and Young stays Young. */
export const EN_STATE_LABEL: Record<CellState, string> = {
  live: "Live",
  dead: "Dead",
  baby: "Young",
  stunted: "Weak",
  vacant: "Empty",
  black: "Not counted",
};

/** Count/legend keys. tx("Weak") would hit field.state-btn.weak ("Débil") before field.weak ("Débiles"). */
const STATE_LABEL_KEY: Record<CellState, MessageKey> = {
  live: "field.live-2",
  dead: "field.dead",
  baby: "field.young",
  stunted: "field.weak",
  vacant: "field.empty",
  black: "field.not-counted",
};

export function stateLabel(state: CellState): string {
  return t(STATE_LABEL_KEY[state]);
}

const STATE_BTN_KEY: Record<CellState, MessageKey> = {
  live: "field.state-btn.live",
  dead: "field.state-btn.dead",
  baby: "field.state-btn.young",
  stunted: "field.state-btn.weak",
  vacant: "field.state-btn.empty",
  black: "field.not-counted",
};

export function stateBtnLabel(state: CellState): string {
  return t(STATE_BTN_KEY[state]);
}
