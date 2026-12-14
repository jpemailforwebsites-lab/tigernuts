import { useEffect, useMemo, useRef, useState } from "react";
import { onHand, type Lot, type Movement } from "@/lib/stock/ledger";
import { lotsForProduct } from "@/lib/stock/lots";
import { isBelowReorder } from "@/lib/stock/reorder";
import { formatAmount } from "@/lib/units";
import {
  CABINET_COLORS,
  CABINET_ORDER_KEY,
  CABINET_PLACE_KEY,
  CABINETS_KEY,
  EXAMPLE_CABINETS,
  placedCabinetId,
  readCabinets,
  readOrder,
  readPlacement,
  writeJson,
  type Cabinet,
} from "@/lib/stock/cabinets";
import "@/stock-cabinets.css";
import { useBackLayer } from "@/components/field/use-back";
import { STOCK_TIPS, TipsButton } from "@/components/field/tips-sheet";
import { PageTitle } from "@/components/field/page-title";
import { countItems } from "@/lib/field/stock-cover";
import { t, tx } from "@/i18n/runtime";


export interface CabinetItem {
  id: string;
  name: string;
  kind: "mass" | "volume";
  unit: string;
  productId: string;
  reorderLevel?: number | null;
}

type Row = CabinetItem & { raw: number; lots: { status: string }[]; low: boolean; expiring: boolean };

export function StockCabinets(props: {
  items: CabinetItem[];
  movements: Movement[];
  lots: Lot[];
  today: string;
  example: boolean;
  askMove?: string | null;
  onAskMoveDone?: () => void;
  onOpenProduct: (item: CabinetItem) => void;
  onReceive: () => void;
  onOpenLog: () => void;
}) {
  const [saved, setSaved] = useState<Cabinet[]>(() => readCabinets());
  const [placement, setPlacement] = useState<Record<string, string>>(() => readPlacement());
  const [order, setOrder] = useState<string[]>(() => readOrder());
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string | null>(CABINET_COLORS[0]);
  const [moving, setMoving] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const asked = useRef<string | null>(null);
  useBackLayer("page", openId != null, () => setOpenId(null));
  useBackLayer("sheet", creating, () => setCreating(false));
  useBackLayer("sheet", moving.length > 0, () => setMoving([]));
  useEffect(() => {
    if (!props.askMove) {
      asked.current = null;
      return;
    }
    if (props.askMove === asked.current) return;
    asked.current = props.askMove;
    setMoving([props.askMove]);
    props.onAskMoveDone?.();
  }, [props.askMove]);
  useEffect(() => {
    const pull = () => {
      setSaved(readCabinets());
      setPlacement(readPlacement());
      setOrder(readOrder());
    };
    window.addEventListener("fv-device-stores", pull);
    return () => window.removeEventListener("fv-device-stores", pull);
  }, []);

  const exampleMode = props.example && saved.length === 0;
  const rows = useMemo<Row[]>(() => props.items.map((item) => {
    const itemLots = lotsForProduct(props.lots, item.productId, props.movements, props.today);
    return {
      ...item,
      raw: onHand(props.movements, item.productId),
      lots: itemLots,
      low: item.reorderLevel != null && isBelowReorder(item.productId, props.movements, item.reorderLevel),
      expiring: itemLots.some((lot) => lot.status === "expiring" || lot.status === "expired"),
    };
  }), [props.items, props.lots, props.movements, props.today]);

  const where = (item: Row) => placedCabinetId(item.productId, item.name, placement, exampleMode);
  const cabinets: Cabinet[] = exampleMode
    ? EXAMPLE_CABINETS.map((cabinet) => ({ id: cabinet.id, name: cabinet.name, place: cabinet.place, color: cabinet.color }))
    : saved;
  const needle = query.trim().toLowerCase();
  const visibleCabinets = cabinets.filter((cabinet) => !needle || cabinet.name.toLowerCase().includes(needle) || rows.some((row) => where(row) === cabinet.id && row.name.toLowerCase().includes(needle)));
  const unsorted = rows.filter((row) => where(row) === "unsorted" && (!needle || row.name.toLowerCase().includes(needle)));
  const open = cabinets.find((cabinet) => cabinet.id === openId) ?? (openId === "unsorted" ? { id: "unsorted", name: "Unsorted", place: "Sort into a cabinet", color: null } : null);
  const inside = (open ? rows.filter((row) => (open.id === "unsorted" ? where(row) === "unsorted" : where(row) === open.id) && (!needle || row.name.toLowerCase().includes(needle))) : [])
    .sort((a, b) => {
      const ai = order.indexOf(a.productId);
      const bi = order.indexOf(b.productId);
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });

  function createCabinet() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next = [...saved, { id: `cab-${Date.now()}`, name: trimmed, color, place: "" }];
    setSaved(next);
    writeJson(CABINETS_KEY, next);
    setCreating(false);
    setName("");
  }

  function moveProduct(productIds: string[], cabinetId: string) {
    const next = { ...placement };
    for (const productId of productIds) next[productId] = cabinetId;
    setPlacement(next);
    writeJson(CABINET_PLACE_KEY, next);
    setMoving([]);
  }

  function removeCabinet(id: string) {
    const base = exampleMode
      ? EXAMPLE_CABINETS.map((cabinet) => ({ id: cabinet.id, name: cabinet.name, place: cabinet.place, color: cabinet.color }))
      : saved;
    const next = base.filter((cabinet) => cabinet.id !== id);
    const place = { ...placement };
    for (const row of rows) if (where(row) === id) place[row.productId] = "unsorted";
    setSaved(next);
    writeJson(CABINETS_KEY, next);
    setPlacement(place);
    writeJson(CABINET_PLACE_KEY, place);
    setOpenId(null);
  }

  function dropOn(productId: string) {
    if (!dragId || dragId === productId) return;
    const ids = inside.map((row) => row.productId);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(productId);
    if (from < 0 || to < 0) return;
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    setOrder(ids);
    writeJson(CABINET_ORDER_KEY, ids);
    setDragId(null);
  }

  return (
    <section className="page stock-page" aria-label={tx("Stock")}>
      {exampleMode && !open ? (
        <div className="cab-topbar">
          <span className="cab-example">{tx("Example data")}</span>
        </div>
      ) : null}
      <div className="cab-head">
        <div className="cab-nameblock">
          <div className="cab-name">
            <PageTitle>{open ? open.name : tx("Stock")}</PageTitle>
            {open ? null : <TipsButton tab="Stock" tips={STOCK_TIPS} />}
          </div>
          <p className="cab-place">
            {open
              ? `${countItems(inside.length)}${open.place ? ` · ${open.place}` : ""}${exampleMode ? " · ex." : ""}`
              : `${t("stock.product-count", { count: props.items.length })} · ${t("stock.cabinet-count", { count: cabinets.length })}${exampleMode ? " · ex." : ""}`}
          </p>
        </div>
        <div className="cab-actions">
          {open ? (
            <button type="button" onClick={() => setOpenId(null)} style={{ height: 36, padding: "0 14px", borderRadius: 18, border: "1px solid #3a4f3f", background: "transparent", color: "#eeece4" }}>{tx("‹ Stock")}</button>
          ) : null}
          <button type="button" onClick={props.onOpenLog} style={{ height: 36, padding: "0 14px", borderRadius: 18, border: "1px solid #3a4f3f", background: "transparent", color: "#eeece4" }}>{tx("Log")}</button>
          <button type="button" onClick={props.onReceive} style={{ height: 36, padding: "0 16px", borderRadius: 18, background: "#e0b84c", color: "#0b100c", border: "none", fontWeight: 700 }}>{tx("+ Receive")}</button>
        </div>
      </div>
      <label className="cab-search">
        <span aria-hidden="true">⌕</span>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={open ? `Search ${open.name}` : tx("Search all products")} aria-label={tx("Search products")} />
      </label>
      {needle && !open ? (
        <div className="sp-list">
          {rows.filter((row) => row.name.toLowerCase().includes(needle)).map((row) => (
            <button key={row.productId} type="button" className="cab-product" onClick={() => props.onOpenProduct(row)}>
              <span style={{ flex: 1, textAlign: "left" }}>
                <b>{row.name}</b>
                <small>{cabinets.find((cabinet) => cabinet.id === where(row))?.name ?? "Unsorted"}</small>
              </span>
              <em>{formatAmount(row.raw, row.unit)}</em>
            </button>
          ))}
        </div>
      ) : null}
      {open ? (
        <>
          {inside.map((row) => (
            <div key={row.productId} className="cab-product" draggable onDragStart={() => setDragId(row.productId)} onDragOver={(event) => event.preventDefault()} onDrop={() => dropOn(row.productId)}>
              <input type="checkbox" aria-label={`Select ${row.name}`} checked={selected.includes(row.productId)} onChange={() => setSelected((current) => current.includes(row.productId) ? current.filter((id) => id !== row.productId) : [...current, row.productId])} />
              <button type="button" aria-label={tx("Reorder")} style={{ background: "none", border: 0, color: "#9caf88", padding: 0 }}>⋮⋮</button>
              <button type="button" onClick={() => props.onOpenProduct(row)} style={{ flex: 1, textAlign: "left", background: "none", border: 0, color: "inherit", padding: 0 }}>
                <b>{row.name}</b>
                <small>{row.low ? "Low · " : ""}{row.lots.length} {tx("lot")}{row.lots.length === 1 ? "" : "s"}</small>
              </button>
              <em>{formatAmount(row.raw, row.unit)}</em>
              <button type="button" onClick={() => setMoving([row.productId])} style={{ background: "none", border: 0, color: "#e0b84c", padding: 0 }}>{tx("Move ›")}</button>
            </div>
          ))}
          {selected.length > 0 ? <button type="button" className="cab-add" onClick={() => setMoving(selected)}>{tx("Move")} {selected.length} {tx("selected")}</button> : null}
          {open.id !== "unsorted" ? <button type="button" className="cab-shelf" onClick={() => removeCabinet(open.id)}>{tx("Remove cabinet · products go to Unsorted")}</button> : null}
          <p className="cab-meta">{exampleMode ? "Drag ⋮⋮ to reorder · Move to put in another cabinet · Sample data" : "Drag ⋮⋮ to reorder · Move puts a product in one cabinet"}</p>
        </>
      ) : (
        <>
          <div className="cab-grid">
            {visibleCabinets.map((cabinet) => {
              const members = rows.filter((row) => where(row) === cabinet.id);
              const low = members.filter((row) => row.low).length;
              const expiring = members.filter((row) => row.expiring).length;
              return (
                <button key={cabinet.id} type="button" className="cab-card" onClick={() => setOpenId(cabinet.id)} style={cabinet.color ? { boxShadow: `inset 3px 0 0 ${cabinet.color}` } : undefined}>
                  <span className="cab-line">
                    <b>{cabinet.name}</b>
                    <span className="cab-count">{countItems(members.length)}</span>
                  </span>
                  <span className="cab-line">
                    <small>{cabinet.place || " "}</small>
                    <small>
                      {low > 0 ? <><i className="cab-dot" style={{ background: "#e0b84c" }} />{low} {tx("low")}</> : null}
                      {expiring > 0 ? <><i className="cab-dot" style={{ background: "#c45c4a" }} />{expiring} {tx("exp")}</> : null}
                    </small>
                  </span>
                </button>
              );
            })}
            <button type="button" className="cab-wide" onClick={() => setOpenId("unsorted")}>
              <span>
                <b>{tx("Unsorted")}</b>
                <small style={{ display: "block" }}>{tx("Sort into a cabinet")}</small>
              </span>
              <span style={{ textAlign: "right" }}>
                <b className="cab-count" style={{ display: "block", color: "#f2efe6" }}>{unsorted.length} {t("stock.new", { count: unsorted.length })}</b>
                {exampleMode ? <small><i className="cab-dot" style={{ background: "#e0b84c" }} />{tx("from receipts")}</small> : null}
              </span>
            </button>
            <button type="button" className="cab-add" onClick={() => setCreating(true)}>{tx("+ Cabinet")}</button>
          </div>
          {exampleMode ? <p className="cab-meta">{tx("Sample data · names, counts and locations are examples")}</p> : null}
        </>
      )}
      {creating ? (
        <div className="cab-sheet" role="dialog" aria-label={tx("New cabinet")}>
          <i className="tank-grab" aria-hidden="true" />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ color: "#e0b84c", margin: 0 }}>{tx("New cabinet")}</h3>
            <button type="button" onClick={() => setCreating(false)} style={{ background: "none", border: 0, color: "#9caf88" }}>{tx("Cancel")}</button>
          </div>
          <label style={{ display: "block", marginTop: 12 }}>
            {tx("Name")}
            <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder={tx("Sprays — Block 2")} />
          </label>
          <p className="cab-meta">{tx("Color · optional")}</p>
          <div className="swatch-pick">
            {CABINET_COLORS.map((swatch) => (
              <button key={swatch} type="button" className={color === swatch ? "on" : ""} style={{ background: swatch }} aria-label={swatch} onClick={() => setColor(color === swatch ? null : swatch)} />
            ))}
          </div>
          <button type="button" className="tank-send-btn" onClick={createCabinet}>{tx("Create cabinet")}</button>
          {exampleMode ? <p className="cab-meta">{tx("Sample data")}</p> : null}
        </div>
      ) : null}
      {moving.length > 0 ? (
        <div className="cab-sheet" role="dialog" aria-label={tx("Move product")}>
          <h3 style={{ color: "#e0b84c" }}>{tx("Move")}</h3>
          {cabinets.map((cabinet) => (
            <button key={cabinet.id} type="button" className="cab-card cab-move" onClick={() => { moveProduct(moving, cabinet.id); setSelected([]); }}>{cabinet.name}</button>
          ))}
          <button type="button" className="cab-wide" onClick={() => { moveProduct(moving, "unsorted"); setSelected([]); }}>{tx("Unsorted")}</button>
          <button type="button" className="cab-shelf" onClick={() => setMoving([])} style={{ marginTop: 8 }}>{tx("Cancel")}</button>
        </div>
      ) : null}
    </section>
  );
}
