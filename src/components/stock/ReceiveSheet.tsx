import { useEffect, useState } from "react";
import type { Lot, Supplier, StorageLocation } from "../../lib/stock/ledger";
import { recordReceived } from "../../lib/stock/ledger";
import type { MassUnit, VolumeUnit } from "../../lib/units";
import { catalogFill } from "@/lib/field/stock-cover";
import { SAMPLE_CATALOG, catalogMatches, type CatalogProduct } from "@/lib/field/stock";
import "@/stock-cabinets.css";
import { tx } from "@/i18n/runtime";


const MASS_UNITS = ["lb", "oz", "kg", "g"] as const;
const VOLUME_UNITS = ["gal", "L", "ml", "fl oz"] as const;
const CREATE_UNITS = ["lb", "gal", "oz", "g"] as const;
const NUTRIENTS = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"] as const;

export interface NewReceiveProduct {
  name: string;
  unit: MassUnit | VolumeUnit;
  kind: "mass" | "volume";
  size: number;
  analysis: { element: string; pct: number }[];
  route?: "soil" | "foliar";
  /** Entered weight per gallon. Blank stays unset. Not a water guess. */
  density?: number | null;
  densityMetric?: boolean;
  pkBasis?: "elemental" | "oxide" | "unknown";
  /** Metallic copper percent. Blank stays unset. */
  mceCu?: number;
}

interface Props {
  productId: string;
  productName: string;
  kind: "mass" | "volume";
  defaultUnit: MassUnit | VolumeUnit;
  analysis?: { element: string; pct: number }[];
  example?: boolean;
  suppliers: Supplier[];
  locations: StorageLocation[];
  onAddSupplier: (name: string) => void | string;
  onAddLocation: (name: string) => void | string;
  onReceive: (lot: Lot, movement: ReturnType<typeof recordReceived>) => void;
  /** When set, Receive can add a product that is not already on the shelf. */
  onCreate?: (product: NewReceiveProduct) => string | null;
  metric?: boolean;
  onClose: () => void;
  /** Signed-in viewer. Submit shows this and writes nothing. */
  writeBlocked?: string | null;
}

const fieldStyle = {
  width: "100%",
  marginTop: 4,
  padding: 10,
  borderRadius: 10,
  border: "1px solid #2a2a28",
  background: "#0E0D0B",
  color: "#eeece4",
  fontSize: 16,
};

type NewProductDraft = {
  name: string;
  route: "soil" | "foliar";
  grade: Record<string, string>;
  pkBasis: "elemental" | "oxide" | "unknown";
  mce: string;
  packs: string;
  size: string;
  unit: MassUnit | VolumeUnit;
  lotNumber: string;
  expiry: string;
  costTotal: string;
  locationId: string;
  supplierId: string;
  newSupplier: string;
  newLocation: string;
  weight: string;
};

/** Survives a tab hop. Cleared only after a successful receive. */
let parkedNewProduct: NewProductDraft | null = null;

export function parkedNewProductDraft(): NewProductDraft | null {
  return parkedNewProduct;
}

export function ReceiveSheet({
  productId,
  productName,
  kind,
  defaultUnit,
  analysis,
  example,
  suppliers,
  locations,
  onAddSupplier,
  onAddLocation,
  onReceive,
  onCreate,
  metric = false,
  onClose,
  writeBlocked = null,
}: Props) {
  const parked = !productId ? parkedNewProduct : null;
  const [creating, setCreating] = useState(!productId);
  const [name, setName] = useState(parked?.name ?? "");
  const [route, setRoute] = useState<"soil" | "foliar">(parked?.route ?? "soil");
  const [grade, setGrade] = useState<Record<string, string>>(parked?.grade ?? {});
  const [pkBasis, setPkBasis] = useState<"elemental" | "oxide" | "unknown">(parked?.pkBasis ?? "unknown");
  const [mce, setMce] = useState(parked?.mce ?? "");
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState("");
  const [packs, setPacks] = useState(parked?.packs ?? "");
  const [size, setSize] = useState(parked?.size ?? "");
  const [unit, setUnit] = useState<MassUnit | VolumeUnit>(
    parked?.unit ?? (!productId && !(CREATE_UNITS as readonly string[]).includes(defaultUnit) ? "lb" : defaultUnit),
  );
  const [lotNumber, setLotNumber] = useState(parked?.lotNumber ?? "");
  const [expiry, setExpiry] = useState(parked?.expiry ?? "");
  const [costTotal, setCostTotal] = useState(parked?.costTotal ?? "");
  const [locationId, setLocationId] = useState(parked?.locationId ?? "");
  const [supplierId, setSupplierId] = useState(parked?.supplierId ?? "");
  const [newSupplier, setNewSupplier] = useState(parked?.newSupplier ?? "");
  const [newLocation, setNewLocation] = useState(parked?.newLocation ?? "");
  const [weight, setWeight] = useState(parked?.weight ?? "");
  const [error, setError] = useState("");
  const kindNow: "mass" | "volume" = creating
    ? (unit === "gal" ? "volume" : "mass")
    : kind;
  const packCount = Number(packs);
  const sizeEach = size.trim() === "" ? 1 : Number(size);
  const totalQty = packCount * sizeEach;
  const amountOk = packs.trim() !== "" && Number.isFinite(totalQty) && totalQty > 0;
  const productOk = creating ? name.trim() !== "" : !!productId;
  const ready = amountOk && productOk;
  const costNum = costTotal.trim() === "" ? null : Number(costTotal);
  const costPer = costNum != null && Number.isFinite(costNum) && ready ? costNum / totalQty : null;
  const savedAnalysis = (analysis ?? []).filter((row) => row.pct > 0);
  const typedAnalysis = NUTRIENTS.flatMap((element) => {
    const text = (grade[element] ?? "").trim();
    if (!text) return [];
    const pct = Number(text);
    if (!Number.isFinite(pct) || pct <= 0) return [];
    return [{ element, pct }];
  });
  const shown = creating ? typedAnalysis : savedAnalysis;
  const nutrientCosts = shown.flatMap((row) => {
    if (costPer == null || row.pct <= 0) return [];
    return [{ el: row.element, cost: costPer / (row.pct / 100) }];
  });
  const pPct = Number(grade.P);
  const kPct = Number(grade.K);
  const showBasis = creating && ((Number.isFinite(pPct) && pPct > 0) || (Number.isFinite(kPct) && kPct > 0));
  const matches = catalogMatches(catalogQuery);

  function pickCatalog(product: CatalogProduct) {
    const filled = catalogFill(product);
    setName(filled.name);
    if ((CREATE_UNITS as readonly string[]).includes(filled.unit)) setUnit(filled.unit as MassUnit | VolumeUnit);
    setSize(String(filled.size));
    const next: Record<string, string> = {};
    for (const element of NUTRIENTS) {
      const pct = filled.analysis[element];
      if (pct != null && pct > 0) next[element] = String(pct);
    }
    setGrade(next);
    setCatalogOpen(false);
    setCatalogQuery("");
  }

  function nutrientLabel(element: string): string {
    if (!showBasis) return element;
    if (element === "P") return pkBasis === "elemental" ? "P" : "P₂O₅";
    if (element === "K") return pkBasis === "elemental" ? "K" : "K₂O";
    return element;
  }

  function missingFields(): string[] {
    const missing: string[] = [];
    if (creating ? !name.trim() : !productId) missing.push("product");
    if (!packs.trim() || !(Number(packs) > 0)) missing.push("amount");
    if (size.trim() !== "" && !(Number(size) > 0)) missing.push("size");
    if (creating) {
      for (const element of NUTRIENTS) {
        const text = (grade[element] ?? "").trim();
        if (!text) continue;
        const pct = Number(text);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) missing.push(`${element} analysis`);
      }
    }
    return missing;
  }

  useEffect(() => {
    if (!error.startsWith("Missing:")) return;
    const missing = missingFields();
    setError(missing.length ? `Missing: ${missing.join(", ")}.` : "");
  }, [error, name, packs, size, productId, creating, grade]);

  function submit() {
    if (writeBlocked) {
      setError(writeBlocked);
      return;
    }
    const missing = missingFields();
    if (creating && mce.trim()) {
      const n = Number(mce);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        setError("Metallic copper % is 0 to 100.");
        return;
      }
    }
    if (missing.length > 0) {
      setError(`Missing: ${missing.join(", ")}.`);
      return;
    }
    let id = productId;
    if (creating) {
      const created = onCreate?.({
        name: name.trim(),
        unit,
        kind: kindNow,
        size: sizeEach > 0 ? sizeEach : 1,
        analysis: typedAnalysis,
        route,
        density: kindNow === "volume" && weight.trim() !== "" ? Number(weight) : null,
        densityMetric: metric,
        pkBasis: showBasis ? pkBasis : "unknown",
        mceCu: mce.trim() === "" ? undefined : Number(mce),
      });
      if (!created) {
        setError("Could not add that product.");
        return;
      }
      id = created;
    }
    let loc = locationId;
    if (!loc && newLocation.trim()) {
      const created = onAddLocation(newLocation.trim());
      if (typeof created === "string") loc = created;
    }
    setError("");
    const month = /^\d{4}-\d{2}$/.test(expiry) ? `${expiry}-01` : expiry;
    const lot: Lot = {
      id: crypto.randomUUID(),
      productId: id,
      lotNumber: lotNumber.trim(),
      expiry: month.trim() ? month : null,
      supplierId: supplierId || null,
      locationId: loc || null,
      costTotal: costNum != null && Number.isFinite(costNum) ? costNum : null,
      costPerUnit: costPer,
      receivedQty: totalQty,
      unit,
      receivedDate: new Date().toISOString().slice(0, 10),
    };
    onReceive(lot, recordReceived(id, totalQty, unit, lot.id, `Lot ${lot.lotNumber}`));
    if (!productId) parkedNewProduct = null;
    onClose();
  }

  useEffect(() => {
    if (productId) return;
    parkedNewProduct = { name, route, grade, pkBasis, mce, packs, size, unit, lotNumber, expiry, costTotal, locationId, supplierId, newSupplier, newLocation, weight };
  }, [productId, name, route, grade, pkBasis, mce, packs, size, unit, lotNumber, expiry, costTotal, locationId, supplierId, newSupplier, newLocation, weight]);

  const sheet = !productId;
  return (
    <div
      role="dialog"
      aria-modal={sheet ? undefined : true}
      aria-label={sheet ? "New product" : `Receive ${productName}`}
      className={sheet ? "cab-sheet" : undefined}
      style={sheet ? { color: "#eeece4", zIndex: 40 } : { position: "fixed", inset: 0, zIndex: 80, background: "#0c0e0c", color: "#eeece4", overflow: "auto" }}
    >
      <div style={{ padding: 16, maxWidth: 520, margin: "0 auto", minHeight: "100%" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <span style={{ fontSize: 11, color: "#9caf88" }}>{tx("◆ FIELDVIEW")}</span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {example ? <span style={{ fontSize: 10, border: "1px dashed #C4A035", borderRadius: 12, padding: "2px 8px", color: "#C4A035" }}>{tx("EXAMPLE DATA")}</span> : null}
            <button type="button" aria-label={tx("Close")} onClick={onClose} style={{ background: "none", border: "none", color: "#eeece4", fontSize: 20 }}>×</button>
          </div>
        </header>
        <h1 style={{ margin: "0 0 4px", fontSize: 28, color: "#C4A035" }}>{tx("Receive")}</h1>
        <p style={{ margin: "0 0 12px", fontSize: 13, color: "#9caf88" }}>{creating ? "New product · analysis is what you type" : "Known product · nothing is filled in for you"}{example ? " · ex." : ""}</p>
        {onCreate && productId ? (
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <button type="button" onClick={() => { setCreating(false); setError(""); }} style={{ padding: "6px 12px", borderRadius: 10, border: "1px solid #3a4f3f", background: creating ? "transparent" : "#C4A035", color: creating ? "#eeece4" : "#1a1408" }}>{tx("Restock")}</button>
            <button type="button" onClick={() => { setCreating(true); setError(""); if (unit === "ml") setUnit("gal"); }} style={{ padding: "6px 12px", borderRadius: 10, border: "1px solid #3a4f3f", background: creating ? "#C4A035" : "transparent", color: creating ? "#1a1408" : "#eeece4" }}>{tx("New product")}</button>
          </div>
        ) : null}
        {creating ? (
          <button type="button" className="rcv-search" onClick={() => setCatalogOpen(true)}>
            <span className="rcv-search-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M15.5 15.5 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: "block", fontSize: 16 }}>{tx("Search")}</b>
              <small style={{ color: "#9caf88" }}>{tx("Sample catalog ·")} {SAMPLE_CATALOG.length} {tx("products + yours")}</small>
            </span>
            <span aria-hidden="true" style={{ color: "#9caf88" }}>›</span>
          </button>
        ) : null}
        {creating ? (
          <label style={{ fontSize: 11, color: "#9caf88", display: "block", marginBottom: 8 }}>{tx("NAME")}
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label={tx("Product name")} placeholder={tx("Product name")} style={fieldStyle} />
          </label>
        ) : (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 20, color: "#C4A035" }}>{productName}</h2>
            <span style={{ fontSize: 11, padding: "4px 8px", borderRadius: 10, background: "#1a3a3a", color: "#5ec8c8" }}>{tx("From saved product")}</span>
          </div>
        )}
        {creating ? (
          <label style={{ fontSize: 11, color: "#9caf88", display: "block", marginBottom: 8 }}>{tx("UNIT")}
            <select value={unit} aria-label={tx("Unit")} onChange={(e) => setUnit(e.target.value as MassUnit | VolumeUnit)} style={fieldStyle}>
              {CREATE_UNITS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        ) : null}
        {creating && unit === "gal" ? (
          <label style={{ fontSize: 11, color: "#9caf88", display: "block", marginBottom: 8 }}>{tx("WEIGHT PER GALLON ·")} {metric ? "kg/L" : "lb/gal"} {tx("· blank stays unset")}
            <input inputMode="decimal" aria-label={tx("Weight per gallon")} placeholder={metric ? "kg/L" : "lb/gal"} value={weight} onChange={(e) => setWeight(e.target.value)} style={fieldStyle} />
          </label>
        ) : null}
        {creating ? (
          <div role="group" aria-label={tx("Usual use")} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <button type="button" onClick={() => setRoute("soil")} style={{ flex: 1, padding: 10, borderRadius: 10, border: "1px solid #3a4f3f", background: route === "soil" ? "#C4A035" : "transparent", color: route === "soil" ? "#1a1408" : "#eeece4", fontWeight: 700 }}>{tx("Soil")}</button>
            <button type="button" onClick={() => setRoute("foliar")} style={{ flex: 1, padding: 10, borderRadius: 10, border: "1px solid #3a4f3f", background: route === "foliar" ? "#C4A035" : "transparent", color: route === "foliar" ? "#1a1408" : "#eeece4", fontWeight: 700 }}>{tx("Foliar")}</button>
          </div>
        ) : null}
        {creating ? (
          <div style={{ marginBottom: 12 }}>
            <p style={{ fontSize: 11, color: "#9caf88", margin: "0 0 6px" }}>{tx("ANALYSIS · percent, blank is 0")}</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
              {NUTRIENTS.map((element) => (
                <label key={element} style={{ fontSize: 11, color: "#9caf88" }}>{nutrientLabel(element)}
                  <input inputMode="decimal" aria-label={`${element} analysis`} value={grade[element] ?? ""} onChange={(e) => setGrade((prev) => ({ ...prev, [element]: e.target.value }))} placeholder="0" style={fieldStyle} />
                </label>
              ))}
            </div>
            {showBasis ? (
              <div className="sk-field" style={{ marginTop: 12 }}>
                <span>{tx("P and K on the label")}</span>
                <div className="rcv-basis" role="group" aria-label={tx("Phosphorus and potassium basis")}>
                  <button type="button" aria-pressed={pkBasis === "oxide"} onClick={() => setPkBasis("oxide")}>{tx("P₂O₅ and K₂O")}</button>
                  <button type="button" aria-pressed={pkBasis === "elemental"} onClick={() => setPkBasis("elemental")}>{tx("Elemental")}</button>
                  <button type="button" aria-pressed={pkBasis === "unknown"} onClick={() => setPkBasis("unknown")}>{tx("Not set")}</button>
                </div>
              </div>
            ) : null}
            <label style={{ fontSize: 11, color: "#9caf88", display: "block", marginTop: 12 }}>{tx("METALLIC COPPER %")}
              <input inputMode="decimal" aria-label={tx("Metallic copper %")} value={mce} onChange={(e) => setMce(e.target.value)} placeholder={tx("Optional")} style={fieldStyle} />
              <small style={{ display: "block", marginTop: 4 }}>{tx("On the label as Metallic Copper Equivalent.")}</small>
            </label>
          </div>
        ) : shown.length > 0 ? (
          <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
            {shown.map((row) => (
              <span key={row.element} style={{ fontSize: 12, padding: "4px 10px", borderRadius: 12, background: "#1a1f1a", color: "#9caf88" }}>{row.element} {row.pct}%</span>
            ))}
          </div>
        ) : null}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
          <label style={{ fontSize: 11, color: "#9caf88" }}>{tx("PACKS")}
            <input inputMode="decimal" value={packs} onChange={(e) => setPacks(e.target.value)} placeholder={tx("packs")} aria-label={tx("Packs")} style={fieldStyle} />
          </label>
          <label style={{ fontSize: 11, color: "#9caf88" }}>{tx("SIZE ·")} {unit}
            <input inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value)} placeholder={tx("size")} aria-label={tx("Size")} style={fieldStyle} />
          </label>
          {creating ? null : (
          <label style={{ fontSize: 11, color: "#9caf88" }}>{tx("UNIT")}
            <select value={unit} aria-label={tx("Unit")} onChange={(e) => setUnit(e.target.value as MassUnit | VolumeUnit)} style={fieldStyle}>
              {(kindNow === "mass" ? MASS_UNITS : VOLUME_UNITS).map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          )}
          <label style={{ fontSize: 11, color: "#9caf88" }}>{tx("LOT")}
            <input value={lotNumber} onChange={(e) => setLotNumber(e.target.value)} aria-label={tx("Lot number")} style={fieldStyle} />
          </label>
          <label style={{ fontSize: 11, color: "#9caf88" }}>{tx("EXPIRY")}
            <input type="month" value={expiry} onChange={(e) => setExpiry(e.target.value)} aria-label={tx("Expiry month")} style={fieldStyle} />
          </label>
          <label style={{ fontSize: 11, color: "#9caf88" }}>{tx("COST")}
            <input inputMode="decimal" value={costTotal} onChange={(e) => setCostTotal(e.target.value)} placeholder={tx("total")} aria-label={tx("Cost total")} style={fieldStyle} />
          </label>
          <label style={{ fontSize: 11, color: "#9caf88" }}>{tx("LOCATION")}
            <select value={locationId} aria-label={tx("Location")} onChange={(e) => setLocationId(e.target.value)} style={fieldStyle}>
              <option value="">—</option>
              {locations.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
        </div>
        <label style={{ fontSize: 11, color: "#9caf88", display: "block", marginBottom: 8 }}>{tx("SUPPLIER")}
          <select value={supplierId} aria-label={tx("Supplier")} onChange={(e) => setSupplierId(e.target.value)} style={fieldStyle}>
            <option value="">—</option>
            {suppliers.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
          <span style={{ display: "flex", gap: 4, marginTop: 4 }}>
            <input placeholder={tx("Add supplier")} value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} style={{ ...fieldStyle, marginTop: 0, flex: 1 }} />
            <button type="button" onClick={() => {
              if (!newSupplier.trim()) return;
              const created = onAddSupplier(newSupplier.trim());
              setNewSupplier("");
              if (typeof created === "string") setSupplierId(created);
            }}>+</button>
          </span>
        </label>
        <label style={{ fontSize: 11, color: "#9caf88", display: "block", marginBottom: 12 }}>{tx("ADD LOCATION")}
          <span style={{ display: "flex", gap: 4, marginTop: 4 }}>
            <input placeholder={tx("Add location")} value={newLocation} onChange={(e) => setNewLocation(e.target.value)} style={{ ...fieldStyle, marginTop: 0, flex: 1 }} />
            <button type="button" onClick={() => {
              if (!newLocation.trim()) return;
              const created = onAddLocation(newLocation.trim());
              setNewLocation("");
              if (typeof created === "string") setLocationId(created);
            }}>+</button>
          </span>
        </label>
        {nutrientCosts.length > 0 ? (
          <div style={{ fontSize: 12, border: "1px dashed #2a2a28", borderRadius: 8, padding: 8, color: "#9caf88", marginBottom: 12 }}>
            $ / {unit} {tx("nutrient · from analysis")}{example ? " · ex." : ""}
            <div>
              {nutrientCosts.map((row) => <span key={row.el} style={{ marginRight: 8 }}>{row.el} ${row.cost.toFixed(2)}</span>)}
            </div>
          </div>
        ) : null}
        {error ? <p role="alert" style={{ color: "#c45c4a", fontSize: 15, fontWeight: 750, margin: "0 0 8px", background: "#1a100e", border: "1px solid #c45c4a", borderRadius: 12, padding: 12 }}>{error}</p> : null}
        <button type="button" onClick={submit} style={{ width: "100%", marginTop: 8, marginBottom: 24, padding: 14, borderRadius: 14, background: "#C4A035", color: "#1a1408", border: "none", fontWeight: 600, fontSize: 16 }}>
          {ready ? `Receive ${totalQty.toLocaleString("en-US")} ${unit}` : "Receive"}
        </button>
      </div>
      {catalogOpen ? (
        <div role="dialog" aria-modal="true" aria-label={tx("Search catalog")} style={{ position: "fixed", inset: 0, zIndex: 90, background: "#0c0e0c", color: "#eeece4", overflow: "auto" }}>
          <div style={{ padding: 16, maxWidth: 520, margin: "0 auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, color: "#C4A035" }}>{tx("Search")}</h2>
              <button type="button" aria-label={tx("Close catalog")} onClick={() => setCatalogOpen(false)} style={{ background: "none", border: "none", color: "#eeece4", fontSize: 20 }}>×</button>
            </div>
            <p style={{ color: "#9caf88", fontSize: 13 }}>{tx("Sample catalog ·")} {SAMPLE_CATALOG.length} {tx("products + yours")}</p>
            <label className="cab-search">
              <span aria-hidden="true">⌕</span>
              <input value={catalogQuery} onChange={(event) => setCatalogQuery(event.target.value)} placeholder={tx("Search the catalog")} aria-label={tx("Search the catalog")} />
            </label>
            <div>
              {matches.map((item) => (
                <button key={item.id} type="button" className="cab-product" onClick={() => pickCatalog(item)}>
                  <span style={{ flex: 1, textAlign: "left" }}>
                    <b>{item.name}</b>
                    <small>{item.form === "liquid" ? "Liquid" : "Dry"} · {item.brand}</small>
                  </span>
                </button>
              ))}
              {matches.length === 0 ? <p style={{ color: "#9caf88" }}>{tx("No catalog match.")}</p> : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
