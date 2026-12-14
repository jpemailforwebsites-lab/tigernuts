import { useState } from "react";
import type { Movement } from "../../lib/stock/ledger";
import { formatAmount } from "../../lib/units";
import { formatDay } from "@/lib/field/units";
import { useBackLayer } from "@/components/field/use-back";
import { t, tx } from "@/i18n/runtime";


interface Props {
  movements: Movement[];
  productNames: Record<string, string>;
  lotNumbers: Record<string, string>;
  example?: boolean;
  onClose: () => void;
}

const TYPE_LABEL: Record<string, string> = { Received: "RECV", Used: "USED", Adjusted: "ADJ", Counted: "COUNT" };
const TYPE_COLOR: Record<string, string> = { Received: "#3D9A55", Used: "#5b8def", Adjusted: "#C4A035", Counted: "#9caf88" };

function matches(type: string, filter: string): boolean {
  if (filter === "all") return true;
  if (filter === "adjust") return type === "Adjusted";
  return type.toLowerCase() === filter;
}

export function MovementLog({ movements, productNames, lotNumbers, example, onClose }: Props) {
  useBackLayer("page", true, onClose);
  const [filter, setFilter] = useState<string>("all");
  const sorted = [...movements].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const filtered = sorted.filter((m) => matches(m.type, filter));
  const pill = (on: boolean) => ({
    borderRadius: 16,
    padding: "6px 12px",
    border: on ? "none" : "1px solid #3a4034",
    background: on ? "#C4A035" : "transparent",
    color: on ? "#1a1408" : "#eeece4",
    fontSize: 13,
  });
  return (
    <section aria-label={tx("Movement")} style={{ padding: "12px 16px 28px", color: "#eeece4" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <span style={{ fontSize: 11, color: "#9caf88" }}>{tx("◆ FIELDVIEW")}</span>
        {example ? <span style={{ fontSize: 10, border: "1px dashed #C4A035", borderRadius: 12, padding: "2px 8px", color: "#C4A035" }}>{tx("EXAMPLE DATA")}</span> : null}
      </header>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, color: "#C4A035" }}>{tx("Movement")}</h1>
          <p style={{ margin: 0, fontSize: 13, color: "#9caf88" }}>{tx("Audit trail · Stock")}{example ? " · ex." : ""}</p>
        </div>
        <button type="button" onClick={onClose} style={{ padding: "6px 14px", borderRadius: 16, border: "1px solid #3a4034", background: "transparent", color: "#eeece4" }}>{tx("Back")}</button>
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 12, overflowX: "auto" }}>
        {[["all", tx("All")], ["received", tx("Received")], ["used", tx("Used")], ["adjust", t("stock.adjusted-filter")]].map(([id, label]) => (
          <button key={id} type="button" style={pill(filter === id)} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {filtered.length === 0 ? <p style={{ color: "#9caf88" }}>{tx("No movements.")}</p> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {filtered.map((m) => (
            <li key={m.id} style={{ border: "1px solid #2a2a28", borderRadius: 12, padding: 12, marginBottom: 8, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-start", minWidth: 0 }}>
                <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: TYPE_COLOR[m.type] || "#2a2a28", color: "#1a1408", fontWeight: 600 }}>{TYPE_LABEL[m.type] || m.type}</span>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ overflowWrap: "anywhere" }}>{productNames[m.productId] || m.productId}{m.lotId ? ` · ${lotNumbers[m.lotId] || m.lotId}` : ""}</strong>
                  <div style={{ fontSize: 12, color: "#9caf88", overflowWrap: "anywhere" }}>{formatDay(m.date)}{m.sourceLabel ? ` · ${m.sourceLabel}` : m.reason ? ` · ${m.reason}` : ""}{example ? " · ex." : ""}</div>
                </div>
              </div>
              <span style={{ color: m.quantity >= 0 ? "#3D9A55" : "#c45c4a", fontWeight: 600, whiteSpace: "nowrap" }}>{m.quantity >= 0 ? "+" : ""}{formatAmount(m.quantity, m.unit)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
