import type { Nutrient } from "@/lib/field/budget";

/** Live Data page element mark: rounded-square outline, symbol inside. */
export const ELEMENT_COLOR: Record<Nutrient, string> = {
  N: "#3E9A62",
  P: "#E07A3A",
  K: "#7B61C9",
  Ca: "#C4A46A",
  Mg: "#7FA36B",
  S: "#E0B84C",
  Zn: "#4C8FE8",
  B: "#9A6BD0",
  Mn: "#C47A8A",
  Fe: "#C45A4A",
  Cu: "#D08A4C",
};

export function ElementMark(props: { nutrient: Nutrient }) {
  return (
    <i className="el-mark" style={{ color: ELEMENT_COLOR[props.nutrient] }}>
      {props.nutrient}
    </i>
  );
}

export function ElementGroup(props: { children: string }) {
  return <h3 className="el-group">{props.children}</h3>;
}
