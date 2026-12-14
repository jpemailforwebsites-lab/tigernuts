import { createFileRoute, Link } from "@tanstack/react-router";
import { tx } from "@/i18n/runtime";


export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="app-shell">
      <article className="page" aria-label={tx("Privacy")}>
        <p className="t-eyebrow">{tx("FieldView")}</p>
        <h1 className="page-title">{tx("Privacy")}</h1>
        <p>{tx("The field book on this phone is yours until you sign in. After that, edits sync to the shared book for people you invited.")}</p>
        <h2 className="section">{tx("What stays here")}</h2>
        <p>{tx("Vine states, water, labor hours, sprays, and photos you attach stay in this browser until they sync. Labor cost, pay, and overtime are not stored.")}</p>
        <h2 className="section">{tx("What is not cached")}</h2>
        <p>{tx("The app file cache stores scripts, styles, and icons so the book can open with no signal. It does not store sign-in, account, or field API answers. A response that sets a cookie is never saved.")}</p>
        <h2 className="section">{tx("Sign out")}</h2>
        <p>{tx("Sign out deletes the book on this phone and wipes every browser cache before it leaves the account. The next person on a shared phone does not see your fields. If the network drops, the book is already gone. Sign out again when you have a signal so the account cookie is cleared too.")}</p>
        <h2 className="section">{tx("People")}</h2>
        <p>{tx("An admin invites by email. Roles are Viewer, Editor, and Admin. A view-only link lets a signed-in person read the book and nothing else.")}</p>
        <Link to="/" className="btn btn-ghost btn-lg">{tx("Back to the field")}</Link>
      </article>
    </main>
  );
}
