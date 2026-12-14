import { TextureTriangle, type TexturePoint } from "./TextureTriangle";
import { tx } from "@/i18n/runtime";


interface Props {
  fieldName: string;
  acres: number;
  latestTexture: TexturePoint | null;
  nutrients: { id: string; name: string; cost: string; inPlan: boolean }[];
  onAddToPlan: (id: string) => void;
  onOpenPlan: () => void;
  onTestAgain: () => void;
}

export function SoilOverview({ fieldName, acres, latestTexture, nutrients, onAddToPlan, onOpenPlan, onTestAgain }: Props) {
  return (
    <section className="page" aria-label={tx("Soil")}>
      <h1 style={{ color: "#C4A035" }}>{tx("Soil")}</h1>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button type="button" className="pill">{fieldName} ⌄</button>
        <button type="button" className="pill">2026</button>
      </div>
      <p style={{ fontSize: 12, color: "#9caf88" }}>
        {latestTexture ? tx("Sample data · texture module entry") : tx("Sample data · never tested · start CTA")}
      </p>
      <div style={{ display: "flex", gap: 8, margin: "8px 0" }}>
        <button type="button" className="pill">{tx("Whole field")}</button>
        <button type="button" className="pill on">{tx("● Cabernet")}</button>
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 12 }}>
        <button type="button" className="tab on">{tx("Overview")}</button>
        <button type="button" className="tab">{tx("Tests")}</button>
        <button type="button" className="tab">{tx("Condition")}</button>
      </div>
      <article className="card" style={{ padding: 16, borderRadius: 16, border: "1px solid #2a2a28" }}>
        <h2 style={{ color: "#C4A035", margin: 0 }}>{fieldName} {tx("soil")}</h2>
        <p style={{ fontSize: 13, color: "#9caf88", margin: "4px 0 12px" }}>
          {acres.toFixed(2)} {tx("ac ·")} {latestTexture ? tx("texture leads the table") : tx("no texture class yet")}
        </p>
        <TextureTriangle point={latestTexture} />
        {latestTexture ? (
          <div className="banner" style={{ marginTop: 12, padding: 12, borderRadius: 12, border: "1px solid #C4A035" }}>
            <span>⚠</span>
            <div>
              <strong>{tx("Clay holds water · Cabernet wants drain")}</strong>
              <div style={{ fontSize: 12, color: "#9caf88" }}>{tx("What it means for this varietal · sample case")}</div>
            </div>
          </div>
        ) : null}
        <h3 style={{ fontSize: 12, letterSpacing: 1, color: "#9caf88", margin: "16px 0 8px" }}>{tx("IMPROVE TEXTURE PATH")}</h3>
        <span style={{ float: "right", fontSize: 11, color: "#9caf88" }}>{tx("Cheap → costly")}</span>
        {nutrients.map((n, i) => (
          <div key={n.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0" }}>
            <span style={{ width: 28, height: 28, borderRadius: "50%", border: "1px solid #C4A035", display: "grid", placeItems: "center", color: "#C4A035" }}>
              {i + 1}
            </span>
            <strong style={{ flex: 1 }}>{n.name}</strong>
            <span style={{ fontSize: 12, color: "#9caf88" }}>{n.cost}</span>
            {n.inPlan ? (
              <span style={{ color: "#3D9A55" }}>{tx("In plan")}</span>
            ) : (
              <button type="button" aria-label={`Add ${n.name}`} onClick={() => onAddToPlan(n.id)} style={{ width: 32, height: 32, borderRadius: "50%", border: "1px solid #C4A035", color: "#C4A035", background: "transparent" }}>
                +
              </button>
            )}
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onTestAgain} style={{ flex: 1, border: "1px solid #C4A035", color: "#C4A035", background: "transparent", borderRadius: 12, padding: 12 }}>
            {tx("Test again")}
          </button>
          <button type="button" onClick={onOpenPlan} style={{ flex: 1, background: "#C4A035", color: "#000", border: "none", borderRadius: 12, padding: 12 }}>
            {tx("Open plan")}
          </button>
        </div>
      </article>
      <p style={{ fontSize: 11, color: "#9caf88", marginTop: 8 }}>{tx("Sample data · example only")}</p>
    </section>
  );
}
