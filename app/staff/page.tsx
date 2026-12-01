"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { useTx } from "@/components/useTx.ts";
import { callKyc } from "@/lib/kyc.ts";
import { ARBITER_RULES, EVIDENCE, evidenceLabel } from "@/lib/evidence.ts";
import { formatKobo } from "@/lib/units.ts";
import { short } from "@/components/bits.tsx";

type Application = {
  wallet: string; full_name: string; date_of_birth: string; phone: string; nin: string; status: string;
  submitted_at: string; topup_status: string; topup_error: string | null; flag_reason: string | null; id_photo_url?: string; selfie_url?: string;
};

export default function StaffPage() {
  const [tab, setTab] = useState<"kyc" | "disputes">("kyc");
  return (
    <WalletGate>
      <div className="wrap" style={{ paddingTop: 24 }}>
        <div className="row" role="tablist" style={{ gap: 8 }}>
          {(["kyc", "disputes"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`btn ${tab === t ? "" : "ghost"}`} style={{ flex: "0 0 auto" }} onClick={() => setTab(t)}>{t === "kyc" ? "KYC review" : "Disputes"}</button>)}
        </div>
      </div>
      {tab === "kyc" ? <Staff /> : <Disputes />}
    </WalletGate>
  );
}

type Dispute = {
  trade: { id: number; status: string; seller?: string; buyer?: string; nairaKobo?: number };
  evidence: { id: string; wallet: string; kind: string; note: string | null; url?: string; created_at: string }[];
};

/** Disputed trades with both sides' evidence. The vote itself happens in the escrow contract (2 of 3 arbiters). */
function Disputes() {
  const { account } = useApp();
  const [list, setList] = useState<Dispute[] | null>(null);
  const tx = useTx();
  const load = () => tx.run(async () => setList(await callKyc<Dispute[]>(account!, "staff_disputes")));
  useEffect(() => { load(); }, [account]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="wrap section">
      <h1>Disputes</h1>
      <div className="card pad" style={{ marginBottom: 16 }}>
        <h2>Rules for arbiters</h2>
        <ul>{ARBITER_RULES.map((r) => <li key={r}>{r}</li>)}</ul>
        <p className="small"><strong>Evidence strength:</strong> {EVIDENCE.map((e) => `${e.label} (${e.strength})`).join(" · ")}</p>
        <p className="small muted">To decide, each arbiter calls <code>voteDispute(trade, toBuyer)</code> on that network's escrow contract from their arbiter wallet. The trade settles automatically once 2 of 3 agree.</p>
      </div>
      <button className="btn ghost" onClick={load} disabled={tx.busy}>Refresh</button>
      {tx.error && <p className="error" role="alert">{tx.error}</p>}
      {list?.length === 0 && <p className="muted" style={{ marginTop: 16 }}>No open disputes.</p>}
      {list?.map(({ trade, evidence }) => (
        <div key={trade.id} className="card pad" style={{ marginTop: 16 }}>
          <h2>Trade #{trade.id} <span className="pill Disputed">{trade.status}</span></h2>
          {trade.seller && <p className="small">Seller <span className="mono">{short(trade.seller)}</span> · Buyer <span className="mono">{short(trade.buyer!)}</span> · {formatKobo(BigInt(trade.nairaKobo!))}</p>}
          <table className="table"><thead><tr><th>From</th><th>Evidence</th><th>Note</th><th>Added</th></tr></thead><tbody>
            {evidence.map((e) => <tr key={e.id}>
              <td>{e.wallet === trade.buyer ? "Buyer" : e.wallet === trade.seller ? "Seller" : <span className="mono">{short(e.wallet)}</span>}</td>
              <td><a href={e.url} target="_blank" rel="noreferrer">{evidenceLabel(e.kind)}</a></td>
              <td>{e.note}</td>
              <td className="small">{new Date(e.created_at).toLocaleString("en-NG")}</td>
            </tr>)}
          </tbody></table>
        </div>
      ))}
    </div>
  );
}

function Staff() {
  const { account } = useApp();
  const [apps, setApps] = useState<Application[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const tx = useTx();
  const load = () => tx.run(async () => setApps(await callKyc<Application[]>(account!, "staff_list")));
  useEffect(() => { load(); }, [account]); // eslint-disable-line react-hooks/exhaustive-deps

  const review = (wallet: string, approve: boolean) => tx.run(async () => {
    await callKyc(account!, "staff_review", { wallet, approve, reason: reasons[wallet] ?? "" });
    setApps(await callKyc<Application[]>(account!, "staff_list"));
  }, approve ? "Approved." : "Rejected.");

  return (
    <div className="wrap section">
      <h1>KYC review</h1>
      <p className="small muted">Only applications the automatic ID check flags come here. Until a provider (Dojah or Smile ID) is connected, that's every application.</p>
      <p className="muted">Check that the name, date of birth and NIN match the ID photo, and that the selfie shows the same person holding the same ID. Photo links expire after 60 seconds: press Refresh to reload them.</p>
      <button className="btn ghost" onClick={load} disabled={tx.busy}>Refresh</button>
      {tx.error && <p className="error" role="alert">{tx.error}</p>}
      {tx.done && <p className="notice" role="status">{tx.done}</p>}
      {apps?.length === 0 && <p className="muted" style={{ marginTop: 16 }}>Nothing waiting.</p>}
      {apps?.map((a) => (
        <div key={a.wallet} className="card pad" style={{ marginTop: 16 }}>
          {a.flag_reason && <p className="notice warn small">Flagged: {a.flag_reason}</p>}
          <div className="layout" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <table className="costs"><tbody>
              <tr><td>Name</td><td><strong>{a.full_name}</strong></td></tr>
              <tr><td>Date of birth</td><td>{a.date_of_birth}</td></tr>
              <tr><td>NIN</td><td className="mono">{a.nin}</td></tr>
              <tr><td>Phone</td><td>{a.phone}</td></tr>
              <tr><td>Wallet</td><td className="mono small">{a.wallet}</td></tr>
              <tr><td>Submitted</td><td>{new Date(a.submitted_at).toLocaleString("en-NG")}</td></tr>
            </tbody></table>
            <div className="row">
              {a.id_photo_url && <a href={a.id_photo_url} target="_blank" rel="noreferrer"><img src={a.id_photo_url} alt={`ID photo for ${a.full_name}`} style={{ maxHeight: 220, borderRadius: 8 }} /></a>}
              {a.selfie_url && <a href={a.selfie_url} target="_blank" rel="noreferrer"><img src={a.selfie_url} alt={`Selfie for ${a.full_name}`} style={{ maxHeight: 220, borderRadius: 8 }} /></a>}
            </div>
          </div>
          {a.status === "pending" ? (
            <div className="row" style={{ marginTop: 12, alignItems: "flex-end" }}>
              <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`r-${a.wallet}`}>Reason if rejecting (shown to the user)</label>
                <input id={`r-${a.wallet}`} value={reasons[a.wallet] ?? ""} onChange={(e) => setReasons({ ...reasons, [a.wallet]: e.target.value })} placeholder="e.g. Selfie is blurry" /></div>
              <button className="btn" style={{ flex: "0 0 auto" }} disabled={tx.busy} onClick={() => review(a.wallet, true)}>Approve</button>
              <button className="btn danger" style={{ flex: "0 0 auto" }} disabled={tx.busy || !reasons[a.wallet]?.trim()} onClick={() => review(a.wallet, false)}>Reject</button>
            </div>
          ) : (
            <p className="notice warn" style={{ marginTop: 12 }}>Verified, but the fee credit failed: {a.topup_error}. The sponsor script retries every minute.</p>
          )}
        </div>
      ))}
    </div>
  );
}
