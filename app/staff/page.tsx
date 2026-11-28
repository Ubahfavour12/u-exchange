"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { useTx } from "@/components/useTx.ts";
import { callKyc } from "@/lib/kyc.ts";

type Application = {
  wallet: string; full_name: string; date_of_birth: string; phone: string; nin: string; status: string;
  submitted_at: string; topup_status: string; topup_error: string | null; id_photo_url?: string; selfie_url?: string;
};

export default function StaffPage() {
  return <WalletGate><Staff /></WalletGate>;
}

function Staff() {
  const { pair } = useApp();
  const [apps, setApps] = useState<Application[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const tx = useTx();
  const load = () => tx.run(async () => setApps(await callKyc<Application[]>(pair!, "staff_list")));
  useEffect(() => { load(); }, [pair]); // eslint-disable-line react-hooks/exhaustive-deps

  const review = (wallet: string, approve: boolean) => tx.run(async () => {
    await callKyc(pair!, "staff_review", { wallet, approve, reason: reasons[wallet] ?? "" });
    setApps(await callKyc<Application[]>(pair!, "staff_list"));
  }, approve ? "Approved." : "Rejected.");

  return (
    <div className="wrap section">
      <h1>KYC review</h1>
      <p className="muted">Check that the name, date of birth and NIN match the ID photo, and that the selfie shows the same person holding the same ID. Photo links expire after 60 seconds: press Refresh to reload them.</p>
      <button className="btn ghost" onClick={load} disabled={tx.busy}>Refresh</button>
      {tx.error && <p className="error" role="alert">{tx.error}</p>}
      {tx.done && <p className="notice" role="status">{tx.done}</p>}
      {apps?.length === 0 && <p className="muted" style={{ marginTop: 16 }}>Nothing waiting.</p>}
      {apps?.map((a) => (
        <div key={a.wallet} className="card pad" style={{ marginTop: 16 }}>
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
