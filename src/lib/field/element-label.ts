import { tx } from "../../i18n/runtime.ts";
import type { Nutrient } from "./budget.ts";

const ENGLISH_NAME: Record<Nutrient, string> = {
  N: "Nitrogen",
  P: "Phosphorus",
  K: "Potassium",
  Ca: "Calcium",
  Mg: "Magnesium",
  S: "Sulfur",
  Zn: "Zinc",
  B: "Boron",
  Mn: "Manganese",
  Fe: "Iron",
  Cu: "Copper",
};

/** Display name only. Parsers keep English NUTRIENT_WORD / ELEMENT_NAME. */
export function elementLabel(code: Nutrient): string {
  return tx(ENGLISH_NAME[code]);
}
