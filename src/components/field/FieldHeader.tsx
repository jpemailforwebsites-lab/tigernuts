import React, { useState } from "react";
import { tx, t, activeLocale } from "@/i18n/runtime";

interface Props {
  name: string;
  live: number;
  dead: number;
  syncState: "synced" | "syncing" | "offline" | "local";
  pending: number;
  attention?: number;
  onNewSite: () => void;
  onOpenField: () => void;
  showCounts?: boolean;
}
export function FieldHeader({ name, live, dead, syncState, pending, attention = 0, onNewSite, onOpenField, showCounts = true }: Props) {
  const [showSync, setShowSync] = useState(false);
  const look = attention > 0 && pending === 0 && syncState !== "offline";
  const useShort = activeLocale().shortSyncPills;
  const syncLabel = look
    ? `Needs a look (${attention})`
    : syncState === "synced"
    ? (useShort ? t("sync.synced.short") : t("sync.synced"))
    : syncState === "syncing"
      ? (pending > 0 ? t(pending === 1 ? "sync.syncing.pending.one" : "sync.syncing.pending", { n: pending }) : t("sync.syncing"))
      : syncState === "local"
        ? "Local"
        : (pending > 0 ? t(pending === 1 ? "sync.offline.pending.one" : "sync.offline.pending", { n: pending }) : (useShort ? t("sync.offline.short") : t("sync.offline")));
  const dot = look
    ? "#C4A035"
    : syncState === "synced" || syncState === "local"
    ? "#9caf88"
    : syncState === "syncing"
      ? "#C4A035"
      : "#c45c4a";
  return (
    <header style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, padding: "8px 12px" }}>
      <button
        type="button"
        onClick={onOpenField}
        style={{
          flex: "0 1 auto",
          minWidth: 0,
          maxWidth: "46%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          background: "#0E0D0B",
          border: "1px solid #2a2a28",
          borderRadius: 16,
          padding: "6px 12px",
          color: "#C4A035",
        }}
      >
        {name} ⌄
      </button>
      {showCounts ? (
      <span style={{ flex: "0 0 auto", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
        <span style={{ color: "#3D9A55" }}>● {live.toLocaleString("en-US")}</span>
        <span style={{ color: "#c45c4a" }}>● {dead.toLocaleString("en-US")}</span>
      </span>
      ) : null}
      <span style={{ flex: 1 }} />
      <button
        type="button"
        aria-label={tx("New field")}
        onClick={onNewSite}
        style={{
          width: 36,
          height: 36,
          borderRadius: 12,
          border: "1px solid #C4A035",
          color: "#C4A035",
          background: "transparent",
          flex: "0 0 auto",
        }}
      >
        +
      </button>
      <button
        type="button"
        aria-label={syncLabel}
        onPointerDown={() => setShowSync(true)}
        onPointerUp={() => setShowSync(false)}
        onPointerCancel={() => setShowSync(false)}
        onPointerLeave={() => setShowSync(false)}
        onMouseEnter={() => setShowSync(true)}
        onMouseLeave={() => setShowSync(false)}
        onBlur={() => setShowSync(false)}
        style={{
          minWidth: 28,
          height: 28,
          borderRadius: 14,
          border: "none",
          background: "transparent",
          flex: "0 0 auto",
          position: "relative",
          padding: 0,
        }}
      >
        <span style={{ position: "relative", display: "inline-flex", width: 10, height: 10 }}>
          <span
            style={{
              display: "inline-block",
              width: 10,
              height: 10,
              borderRadius: "50%",
              background: dot,
            }}
          />
          {syncState === "offline" && pending > 0 ? (
            <span
              style={{
                position: "absolute",
                left: 8,
                top: -7,
                minWidth: 14,
                height: 14,
                padding: "0 3px",
                borderRadius: 7,
                background: "#c45c4a",
                color: "#0E0D0B",
                fontSize: 9,
                lineHeight: "14px",
                fontWeight: 700,
                textAlign: "center",
              }}
            >
              {pending > 99 ? "99" : pending}
            </span>
          ) : null}
        </span>
        {showSync ? (
          <span
            style={{
              position: "absolute",
              right: "100%",
              top: "50%",
              transform: "translateY(-50%)",
              marginRight: 6,
              background: "#0E0D0B",
              border: "1px solid #2a2a28",
              borderRadius: 8,
              padding: "4px 8px",
              fontSize: 12,
              whiteSpace: "nowrap",
              zIndex: 2,
            }}
          >
            {syncLabel}
          </span>
        ) : null}
      </button>
    </header>
  );
}
