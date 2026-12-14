import React, { useState } from "react";
import { ErrorLog } from "../observability/ErrorLog";
import { tx } from "@/i18n/runtime";

export function SettingsPage() {
  const [showLog, setShowLog] = useState(false);
  return (
    <section className="page" aria-label={tx("Settings")}>
      <h2 className="page-title">{tx("Settings")}</h2>
      <button
        type="button"
        onClick={() => setShowLog(true)}
        style={{
          display: "block",
          width: "100%",
          textAlign: "left",
          padding: 14,
          borderRadius: 12,
          border: "1px solid #2a2a28",
          background: "#0E0D0B",
          color: "#eeece4",
          marginBottom: 8,
        }}
      >
        {tx("Error log")}
      </button>
      {showLog ? <ErrorLog /> : null}
    </section>
  );
}
