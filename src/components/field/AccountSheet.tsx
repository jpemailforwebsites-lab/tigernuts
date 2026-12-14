import React, { useState } from "react";
import { ErrorLog } from "../observability/ErrorLog";
import { tx } from "@/i18n/runtime";

interface Props {
  onClose: () => void;
}
export function AccountSheet({ onClose }: Props) {
  const [showLog, setShowLog] = useState(false);
  return (
    <div className="sheet" role="dialog" aria-modal="true" style={{ background: "#0c100d", padding: 16, color: "#eeece4" }}>
      <h3>{tx("Account")}</h3>
      <ul style={{ listStyle: "none", padding: 0, margin: "12px 0" }}>
        <li style={{ padding: "10px 0", borderBottom: "1px solid #2a2a28" }}>{tx("Area")}</li>
        <li style={{ padding: "10px 0", borderBottom: "1px solid #2a2a28" }}>{tx("Volume")}</li>
        <li style={{ padding: "10px 0", borderBottom: "1px solid #2a2a28" }}>{tx("Temperature")}</li>
        <li>
          <button
            type="button"
            onClick={() => setShowLog(true)}
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              padding: "10px 0",
              background: "none",
              border: "none",
              color: "#eeece4",
              fontSize: 16,
            }}
          >
            {tx("Error log")}
          </button>
        </li>
      </ul>
      {showLog ? <ErrorLog /> : null}
      <button type="button" onClick={onClose}>
        {tx("Close")}
      </button>
    </div>
  );
}
