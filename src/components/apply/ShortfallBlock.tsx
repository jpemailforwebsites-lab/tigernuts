import React from "react";
import { formatAmount } from "../../lib/units";
import { tx } from "@/i18n/runtime";

export interface ShortItem {
  name: string;
  needed: number;
  onHand: number;
  short: number;
  unit: string;
}
export function ShortfallBlock({ items }: { items: ShortItem[] }) {
  if (items.length === 0) return null;
  return (
    <div role="alert" style={{ background: "#1a100e", border: "1px solid #c45c4a", borderRadius: 12, padding: 12, margin: "8px 0" }}>
      <strong style={{ color: "#c45c4a" }}>{tx("Not enough on hand")}</strong>
      <ul style={{ margin: "8px 0 0", paddingLeft: 16 }}>
        {items.map((s, i) => (
          <li key={i} style={{ marginBottom: 4, color: "#eeece4" }}>
            {s.name}{tx(": need")} {formatAmount(s.needed, s.unit)}{tx(", have")} {formatAmount(s.onHand, s.unit)}{tx(", short")} {formatAmount(s.short, s.unit)}
          </li>
        ))}
      </ul>
    </div>
  );
}
