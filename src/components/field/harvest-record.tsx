import { useState } from "react";
import { seasonOf } from "@/lib/field/budget";
import { activeVarietals } from "@/lib/field/doc";
import { harvestIssues, plantedSnapshot, tenthsFromBrix } from "@/lib/field/season";
import type { FieldDoc, HarvestRecord as PickRecord, Op } from "@/lib/field/types";
import { formatDay } from "@/lib/field/units";
import { Confirm } from "./panels";
import { tx } from "@/i18n/runtime";


type Unit = "tons" | "tpa";

function latestPick(doc: FieldDoc, scope: string, season: number): PickRecord | undefined {
  return doc.harvests
    .filter((row) => (row.varietalId || "") === scope && row.date && seasonOf(row.date, doc.lat) === season)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

function brixField(tenths: number | null | undefined): string {
  return tenths == null ? "" : (tenths / 10).toFixed(1);
}

/** Record this season's pick for the field or one varietal. Stored as tons on the harvest record. */
export function HarvestRecord(props: {
  doc: FieldDoc;
  season: number;
  today: string;
  onCommit?: (op: Op) => unknown;
}) {
  const varietals = activeVarietals(props.doc);
  const current = seasonOf(props.today, props.doc.lat);
  const writable = props.season === current && !!props.onCommit;
  const [scope, setScope] = useState("");
  const seeded = latestPick(props.doc, "", props.season);
  const [date, setDate] = useState(seeded?.date ?? props.today);
  const [unit, setUnit] = useState<Unit>("tons");
  const [amount, setAmount] = useState(seeded ? String(seeded.tons) : "");
  const [brix, setBrix] = useState(brixField(seeded?.brixTenths));
  const [ph, setPh] = useState("");
  const [note, setNote] = useState(seeded?.note ?? "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [ask, setAsk] = useState<string | null>(null);
  const snap = plantedSnapshot(props.doc, scope);
  const acres = snap.acres;
  const picks = props.doc.harvests
    .filter((row) => row.date && seasonOf(row.date, props.doc.lat) === props.season)
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  function load(nextScope: string) {
    const existing = latestPick(props.doc, nextScope, props.season);
    setDate(existing?.date ?? props.today);
    setAmount(existing ? String(existing.tons) : "");
    setUnit("tons");
    setBrix(brixField(existing?.brixTenths));
    setPh("");
    setNote(existing?.note ?? "");
    setSaved("");
    setError("");
  }

  function save() {
    if (!writable || !props.onCommit) return;
    const raw = Number(amount);
    if (!amount.trim() || !Number.isFinite(raw) || raw <= 0) {
      setError(unit === "tpa" ? "Enter tons per acre above 0." : "Enter tons above 0.");
      return;
    }
    if (unit === "tpa" && !(acres > 0)) {
      setError("This scope has no planted acres, so tons per acre cannot be converted.");
      return;
    }
    const tons = unit === "tpa" ? raw * acres : raw;
    if (tons > 10000) {
      setError("Tons must be above 0 and at most 10,000.");
      return;
    }
    let phValue: number | null = null;
    if (ph.trim()) {
      const parsed = Number(ph);
      if (!Number.isFinite(parsed) || parsed < 2 || parsed > 5) {
        setError("pH must be from 2 to 5, or blank.");
        return;
      }
      phValue = parsed;
    }
    let brixTenths: number | null = null;
    if (brix.trim()) {
      const parsed = tenthsFromBrix(Number(brix));
      if (parsed == null) {
        setError("Brix is 0 to 40, stored to a tenth.");
        return;
      }
      brixTenths = parsed;
    }
    if (phValue != null && brixTenths == null) {
      setError("Enter Brix with pH.");
      return;
    }
    const existing = latestPick(props.doc, scope, props.season);
    const record: PickRecord = {
      id: existing?.id || crypto.randomUUID(),
      date,
      varietalId: scope,
      tons,
      plantedAcres: existing ? existing.plantedAcres : snap.acres,
      plantedVines: existing ? existing.plantedVines : snap.vines,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(brixTenths != null ? { brixTenths } : {}),
    };
    const reason = harvestIssues(props.doc, record);
    if (reason) {
      setError(reason);
      return;
    }
    const result = props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "harvest.upsert",
      baseVersion: props.doc.version,
      record,
    });
    if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
      setError((result as { reason?: string }).reason || "The harvest was not saved.");
      return;
    }
    if (phValue != null && brixTenths != null) {
      const sample = {
        id: `ripe-${record.id}`,
        date,
        varietalId: scope,
        brixTenths,
        ph: phValue,
        ta: null,
        berries: null,
        method: "harvest",
      };
      const ripe = props.onCommit({
        id: crypto.randomUUID(),
        fieldId: props.doc.id,
        type: "ripeness.upsert",
        baseVersion: props.doc.version,
        sample,
      });
      if (ripe && typeof ripe === "object" && "ok" in ripe && (ripe as { ok: boolean }).ok === false) {
        setError((ripe as { reason?: string }).reason || "pH was not saved.");
        return;
      }
    }
    setError("");
    setSaved(scope ? (varietals.find((item) => item.id === scope)?.name || "Varietal") : "Whole field");
  }

  function remove(id: string) {
    if (!writable || !props.onCommit) return;
    const result = props.onCommit({
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      type: "harvest.delete",
      baseVersion: props.doc.version,
      recordId: id,
    });
    if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
      setError((result as { reason?: string }).reason || "The harvest was not deleted.");
      return;
    }
    setError("");
    if (latestPick(props.doc, scope, props.season)?.id === id) {
      setDate(props.today);
      setAmount("");
      setBrix("");
      setNote("");
      setSaved("");
    }
  }

  return (
    <form className="sp-card" aria-label={tx("Record harvest")} onSubmit={(event) => { event.preventDefault(); save(); }}>
      <header className="sp-card-head"><b>{tx("Harvest")} {props.season}</b></header>
      {writable ? (
        <>
          <p className="sp-meta">{tx("Date, tons, optional Brix and pH, and an optional note.")}</p>
          <label className="sp-meta">{tx("Scope")}
            <select className="sp-select" aria-label={tx("Harvest scope")} value={scope} onChange={(event) => { setScope(event.target.value); load(event.target.value); }}>
              <option value="">{tx("Whole field")}</option>
              {varietals.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="sp-meta">{tx("Date")}
            <input className="sp-input" type="date" aria-label={tx("Harvest date")} value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <div className="sp-harvest-row">
            <select className="sp-select" aria-label={tx("Harvest unit")} value={unit} onChange={(event) => setUnit(event.target.value as Unit)}>
              <option value="tons">{tx("Tons")}</option>
              <option value="tpa">{tx("Tons per acre")}</option>
            </select>
            <input className="sp-input" inputMode="decimal" aria-label={tx("Harvest amount")} placeholder={unit === "tpa" ? "t/ac" : "Tons"} value={amount} onChange={(event) => setAmount(event.target.value)} />
          </div>
          {unit === "tpa" ? <p className="sp-meta">{acres > 0 ? `${acres.toFixed(2)} ac planted in this scope` : "No planted acres in this scope"}</p> : null}
          <label className="sp-meta">{tx("Brix")}
            <input className="sp-input" inputMode="decimal" aria-label={tx("Harvest brix")} placeholder={tx("Optional")} value={brix} onChange={(event) => setBrix(event.target.value)} />
          </label>
          <label className="sp-meta">pH
            <input className="sp-input" inputMode="decimal" aria-label={tx("Harvest pH")} placeholder={tx("Optional")} value={ph} onChange={(event) => setPh(event.target.value)} />
          </label>
          <label className="sp-meta">{tx("Note")}
            <input className="sp-input" aria-label={tx("Harvest notes")} maxLength={500} placeholder={tx("Optional")} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          {error ? <p className="note warn">{error}</p> : null}
          {saved ? <p className="sp-meta">{tx("Saved")} {saved}{tx(". Plan shows Yield")} {props.season}.</p> : null}
          <button type="submit" className="sp-primary">{tx("Save harvest")}</button>
        </>
      ) : (
        <p className="sp-meta">{tx("Harvest is entered on the current season.")}</p>
      )}
      {picks.length ? picks.map((record) => {
        const name = record.varietalId ? varietals.find((item) => item.id === record.varietalId)?.name || "Varietal" : "Whole field";
        const bx = record.brixTenths == null ? "—" : (record.brixTenths / 10).toFixed(1);
        return (
          <div key={record.id} className="sp-meta">
            <b>{name}</b> · {formatDay(record.date)} · {record.tons} {tx("t ·")} {bx}
            {record.note?.trim() ? ` · ${record.note.trim()}` : ""}
            {writable ? <button type="button" className="sp-link" onClick={() => setAsk(record.id)}>{tx("Delete")}</button> : null}
          </div>
        );
      }) : null}
      {ask ? (
        <Confirm
          title={tx("Delete this pick?")}
          body="The tons come off the harvest list."
          onCancel={() => setAsk(null)}
          onConfirm={() => { const id = ask; setAsk(null); remove(id); }}
        />
      ) : null}
    </form>
  );
}
