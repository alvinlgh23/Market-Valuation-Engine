"use client";
import { FormEvent, useEffect, useState } from "react";

// Owner sign-in: unlocks watchlist edits and refreshes on the public site. The key is never stored in the browser.
export default function OwnerPage() {
  const [state, setState] = useState<{ owner: boolean; open: boolean } | null>(null);
  const [key, setKey] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => { fetch("/api/owner").then((r) => r.json()).then(setState).catch(() => setState({ owner: false, open: false })); }, []);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    const response = await fetch("/api/owner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
    const body = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
    setKey("");
    if (body.ok) setState({ owner: true, open: false }); else setMessage(body.error ?? "Sign-in failed.");
  }
  async function signOut() { await fetch("/api/owner", { method: "DELETE" }); setState({ owner: false, open: false }); }

  return <main className="owner-page">
    <h1 className="display-h2">Owner</h1>
    {state == null ? <p>Checking…</p>
      : state.open ? <p>No owner key is set on this machine, so every action is open (local development).</p>
        : state.owner ? <><p>Signed in. Watchlist edits and refreshes are unlocked on this browser for 30 days.</p><button type="button" onClick={signOut}>Sign out</button></>
          : <form onSubmit={signIn}>
            <label htmlFor="owner-key">Owner key</label>
            <input id="owner-key" type="password" autoComplete="current-password" value={key} onChange={(e) => setKey(e.target.value)} />
            <button type="submit" disabled={!key}>Sign in</button>
            {message ? <p role="alert">{message}</p> : null}
          </form>}
  </main>;
}
