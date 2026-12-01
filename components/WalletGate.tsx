"use client";
import { useState, type ReactNode } from "react";
import { useApp } from "./Providers.tsx";
import { MIN_PASSWORD, newRecoveryPhrase, saveWallet, unlock } from "@/lib/wallet.ts";

/** Shows children only once there is an unlocked wallet; otherwise create, import or unlock. */
export function WalletGate({ children }: { children: ReactNode }) {
  const { address, account, setWallet } = useApp();
  if (address && account) return <>{children}</>;
  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      {address ? <Unlock address={address} onDone={(p) => setWallet(p.address, p)} /> : <Setup onDone={(p) => setWallet(p.address, p)} />}
    </div>
  );
}

type Done = { onDone: (p: Awaited<ReturnType<typeof unlock>>) => void };

function Unlock({ address, onDone }: Done & { address: string }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="card pad" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try { onDone(await unlock(pw)); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <h1>Unlock your wallet</h1>
      <p className="mono muted">{address}</p>
      <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn block" disabled={busy}>{busy ? "Unlocking…" : "Unlock"}</button>
    </form>
  );
}

function Setup({ onDone }: Done) {
  const [mode, setMode] = useState<"choose" | "create" | "import">("choose");
  const [phrase, setPhrase] = useState("");
  const [savedIt, setSavedIt] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  if (mode === "choose") return (
    <div className="card pad">
      <h1>Welcome to U-Exchange</h1>
      <p>Your wallet lives on this device. Only you hold the key, so only you can move your coins. The same address works on every network U-Exchange supports.</p>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn" onClick={() => { setPhrase(newRecoveryPhrase()); setMode("create"); }}>Create a new wallet</button>
        <button className="btn secondary" onClick={() => setMode("import")}>I have a recovery phrase</button>
      </div>
    </div>
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (pw !== pw2) { setErr("Passwords don't match."); return; }
    setBusy(true);
    try { onDone(await saveWallet(phrase, pw)); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  return (
    <form className="card pad" onSubmit={submit}>
      {mode === "create" ? <>
        <h1>Your recovery phrase</h1>
        <p className="notice warn">Write these 12 words on paper, in order, and keep them safe. They are the only way to recover your wallet. Never share them: anyone with them can take your coins. U-Exchange can't recover them for you.</p>
        <div className="words" aria-label="Recovery phrase">{phrase.split(" ").map((w, i) => <span key={i}>{i + 1}. {w}</span>)}</div>
        <label className="small" style={{ display: "flex", gap: 8, margin: "8px 0 16px" }}>
          <input type="checkbox" style={{ width: "auto" }} checked={savedIt} onChange={(e) => setSavedIt(e.target.checked)} required /> I have written down my 12 words.
        </label>
      </> : <>
        <h1>Restore your wallet</h1>
        <div className="field"><label htmlFor="phrase">Recovery phrase (12 words)</label>
          <textarea id="phrase" required autoComplete="off" spellCheck={false} value={phrase} onChange={(e) => setPhrase(e.target.value)} /></div>
      </>}
      <div className="field"><label htmlFor="pw">Password for this device (min {MIN_PASSWORD} characters)</label>
        <input id="pw" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <div className="field"><label htmlFor="pw2">Confirm password</label>
        <input id="pw2" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => { setMode("choose"); setPhrase(""); setErr(""); }}>Back</button>
        <button className="btn" disabled={busy || (mode === "create" && !savedIt)}>{busy ? "Saving…" : mode === "create" ? "Create wallet" : "Restore wallet"}</button>
      </div>
    </form>
  );
}
