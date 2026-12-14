import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { NEW_FIELD_TIPS, TipsSheet } from "./tips-sheet";
import { tx } from "@/i18n/runtime";


export function EmptySignIn({ signedIn }: { signedIn?: boolean }) {
  if (signedIn) return null;
  return (
    <p className="empty-signin">
      {tx("Already use FieldView?")}{" "}
      <button type="button" className="text-btn" onClick={() => { window.location.assign("/login"); }}>{tx("Sign in")}</button>
      {" "}{tx("to load your fields.")}
    </p>
  );
}

export function NoFieldCard({ onNew, signedIn }: { onNew: () => void; signedIn?: boolean }) {
  const [tips, setTips] = useState(false);
  return (
    <article className="fx-card nf-empty">
      <button type="button" className="nf-help" aria-label={tx("New field tips")} onClick={() => setTips(true)}>
        <CircleHelp size={18} />
      </button>
      <h3>{tx("No field yet")}</h3>
      <p>{tx("Start by mapping your rows.")}</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={onNew}>{tx("+ New field")}</button>
      <EmptySignIn signedIn={signedIn} />
      {tips ? <TipsSheet title={tx("New field")} tips={NEW_FIELD_TIPS} onClose={() => setTips(false)} /> : null}
    </article>
  );
}