import { X } from "lucide-react";
import { viewInfoModel } from "@/lib/field/view-info";
import { CELL_STATES, type CellState, type FieldDoc } from "@/lib/field/types";
import { stateLabel } from "@/lib/field/state-labels";
import { tx } from "@/i18n/runtime";


/** View > Info. Same shell as the vine card. Reads the open field and box; writes nothing. */
export function ViewInfoCard({ doc, keys, onClose }: { doc: FieldDoc; keys: readonly string[]; onClose: () => void }) {
  const labels = Object.fromEntries(CELL_STATES.map((state) => [state, stateLabel(state)])) as Record<CellState, string>;
  const model = viewInfoModel(doc, keys, labels);
  return (
    <section className="vine-tray view-info" aria-label={model.title}>
      <header className="vt-head">
        <h2>{model.title}</h2>
        <button type="button" className="vt-x" aria-label={tx("Close")} onClick={onClose}><X size={18} /></button>
      </header>
      <div className="vi-rows">
        {model.rows.map((row) => (
          <p key={row.state} className={row.muted ? "vi-row is-muted" : "vi-row"}>
            <i className={`swatch swatch-${row.state}`} />
            <span>{row.label}</span>
            <b>{row.count.toLocaleString("en-US")}</b>
            <em>{row.percent}</em>
          </p>
        ))}
      </div>
    </section>
  );
}
