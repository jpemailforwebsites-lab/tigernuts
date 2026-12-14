import React, { useEffect, useState } from "react";
import { clearErrors, errorLogText, errorTabLabel, errorWhen, loadErrors, type ErrorEntry } from "@/lib/field/error-log";
import { tx } from "@/i18n/runtime";


export { clearErrors, errorLogText, errorTabLabel, errorWhen, loadErrors };
export type { ErrorEntry };

export function ErrorLog() {
  const [entries, setEntries] = useState<ErrorEntry[]>([]);
  useEffect(() => {
    setEntries(loadErrors());
  }, []);
  function clear() {
    clearErrors();
    setEntries([]);
  }
  return (
    <section className="page" aria-label={tx("Error log")}>
      <h2 className="page-title">{tx("Error log")}</h2>
      {entries.length === 0 ? (
        <p className="t-caption">{tx("No errors recorded.")}</p>
      ) : (
        <ul>
          {entries.map((e, i) => (
            <li key={i} className="card" style={{ padding: 10, marginBottom: 6 }}>
              <div className="t-caption">{new Date(e.at).toLocaleString()}</div>
              <strong>{e.tab}</strong>
              <div>{e.message}</div>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={clear}>
        {tx("Clear")}
      </button>
    </section>
  );
}
