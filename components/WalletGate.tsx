"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useApp } from "./Providers.tsx";
import { connectInjected, injected, type Account } from "@/lib/tx.ts";
import { MIN_PASSWORD, newRecoveryPhrase, saveWallet, unlock } from "@/lib/wallet.ts";

/** Shows children only once there is an unlocked wallet; otherwise create, import or unlock. */
export function WalletGate({ children }: { children: ReactNode }) {
  const { address, account, setWallet } = useApp();
  if (address && account) return <>{children}</>;
  const done = (p: Account) => setWallet(p.address, p);
  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      {address ? <Unlock address={address} onDone={done} /> : <Setup onDone={done} />}
      <Connect onDone={done} />
    </div>
  );
}

type Done = { onDone: (p: Account) => void };

/** Use a wallet app the person already has. Its key never leaves that app. */
function Connect({ onDone }: Done) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [has, setHas] = useState(false);
  useEffect(() => setHas(!!injected()), []);
  return (
    <div className="card pad" style={{ marginTop: 16 }}>
      <h2>Already have a wallet?</h2>
      {has ? <>
        <p className="muted small">Use MetaMask, Trust Wallet, Binance Web3 Wallet or any wallet app. Your key stays in that app; it will ask you to approve each step.</p>
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn secondary block" disabled={busy} onClick={async () => {
          setBusy(true); setErr("");
          try { onDone(await connectInjected()); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
        }}>{busy ? "Waiting for your wallet…" : "Connect wallet"}</button>
      </> : <p className="muted small">To use MetaMask, Trust Wallet or Binance Web3 Wallet, open this site in that app's built-in browser (or install the MetaMask browser extension), then come back here.</p>}
    </div>
  );
}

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
