import React, { useState } from "react";
import { tx, t, activeLocale } from "@/i18n/runtime";

interface Props {
  state: "synced" | "syncing" | "offline" | "local";
  pending: number;
  conflictCount: number;
  onOpenConflicts: () => void;
  onClose: () => void;
}
export function SyncStatusSheet({ state, pending, conflictCount, onOpenConflicts, onClose }: Props) {
  const [showEmpty, setShowEmpty] = useState(false);
  const useShort = activeLocale().shortSyncPills;
  const label = state === "synced" ? (useShort ? t("sync.synced.short") : t("sync.synced")) : state === "syncing" ? t("sync.syncing") : state === "local" ? "Local" : (pending > 0 ? t(pending === 1 ? "sync.offline.pending.one" : "sync.offline.pending", { n: pending }) : (useShort ? t("sync.offline.short") : t("sync.offline")));
  function openConflicts() {
    if (conflictCount > 0) {
      onOpenConflicts();
    } else {
      setShowEmpty(true);
    }
  }
  if (showEmpty) {
    return (
      <div className="sheet" role="dialog" aria-modal="true" style={{ background: "#0c100d", padding: 16, color: "#eeece4" }}>
        <h3>{tx("Conflicts")}</h3>
        <p className="t-caption">{tx("No conflicts")}</p>
        <button type="button" onClick={() => setShowEmpty(false)}>
          {tx("Back")}
        </button>
      </div>
    );
  }
  return (
    <div className="sheet" role="dialog" aria-modal="true" style={{ background: "#0c100d", padding: 16, color: "#eeece4" }}>
      <h3>{label}</h3>
      <p className="t-caption">{tx("Pending changes ·")} {pending}</p>
      <button
        type="button"
        onClick={openConflicts}
        style={{
          display: "block",
          width: "100%",
          textAlign: "left",
          padding: 12,
          marginTop: 8,
          borderRadius: 10,
          border: "1px solid #C4A035",
          background: "transparent",
          color: "#C4A035",
        }}
      >
        {tx("Conflicts (")}{conflictCount})
      </button>
      <button type="button" onClick={onClose} style={{ marginTop: 12 }}>
        {tx("Close")}
      </button>
    </div>
  );
}
