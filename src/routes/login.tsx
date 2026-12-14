import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { GROK_PROVIDERS, authEnabled, signIn } from "@/lib/auth/client";
import { showTestSignInButton } from "@/lib/field/preview-sign-in";
import { tx } from "@/i18n/runtime";


export const Route = createFileRoute("/login")({ component: Login });

const BEARER_KEY = "grok-auth.bearer-token";

const LOGIN_CSS = `
.login-page{min-height:100dvh;background:#0b100c;color:#f2efe6;font-family:Outfit,system-ui,sans-serif}
.login-page .login-card{width:min(440px,100%);margin:0 auto;padding:48px 16px 24px;display:flex;flex-direction:column;align-items:stretch;gap:12px;box-sizing:border-box}
.login-page .eyebrow{display:block;margin:0;color:#e0b84c;font:600 13px/18px Outfit,system-ui,sans-serif;letter-spacing:.04em}
.login-page h1{margin:0;color:#f2efe6;font:600 32px/38px "Source Serif 4",Georgia,serif}
.login-page .note{margin:0;color:#a9b5aa;font:400 15px/22px Outfit,system-ui,sans-serif}
.login-page .btn{width:100%;height:48px;min-height:48px;display:flex;align-items:center;justify-content:center;border:0;border-radius:12px;background:#e0b84c;color:#0b100c;font:600 16px/1 Outfit,system-ui,sans-serif;cursor:pointer}
.login-page .btn:disabled{opacity:.6}
`;

function Login() {
  const [testSignIn, setTestSignIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setTestSignIn(showTestSignInButton(window.location.hostname));
  }, []);

  const startTest = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/test-sign-in", { method: "POST", credentials: "include" });
      if (response.status === 404) {
        setError("Not available on this site.");
        return;
      }
      if (!response.ok) {
        setError("Could not sign in.");
        return;
      }
      const body = await response.json() as { token?: string };
      if (body.token) window.sessionStorage.setItem(BEARER_KEY, body.token);
      window.localStorage.setItem("fv.activePick", "field-n-test-editor");
      window.location.assign("/");
    } catch {
      setError("Could not sign in.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="app-shell login-page">
      <style>{LOGIN_CSS}</style>
      <div className="login-card">
        <p className="eyebrow">{tx("FieldView")}</p>
        <h1 className="serif-line">{tx("Sign in")}</h1>
        <p className="note">{tx("Sign in with Google or X to open the book.")}</p>
        {authEnabled ? (
          GROK_PROVIDERS.map((provider) => (
            <button
              key={provider.providerId}
              type="button"
              className="btn"
              onClick={() => void signIn(provider.providerId, { callbackURL: "/", errorCallbackURL: "/?signin=failed" })}
            >
              {tx("Continue with")} {provider.label}
            </button>
          ))
        ) : (
          <p className="note">{tx("Sign-in is disabled.")}</p>
        )}
        {testSignIn ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void startTest()}>
            {tx("Test sign-in")}
          </button>
        ) : null}
        {error ? <p className="note">{error}</p> : null}
      </div>
    </main>
  );
}
