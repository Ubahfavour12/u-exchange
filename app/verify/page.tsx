"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { useTx } from "@/components/useTx.ts";
import { callKyc, toJpeg, type KycStatus } from "@/lib/kyc.ts";

export default function VerifyPage() {
  return <WalletGate><Verify /></WalletGate>;
}

function Verify() {
  const { pair, refreshKyc } = useApp();
  const [kyc, setKyc] = useState<KycStatus | null>(null);
  const [f, setF] = useState({ fullName: "", dateOfBirth: "", phone: "", nin: "" });
  const [idPhoto, setIdPhoto] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const tx = useTx();
  const load = useTx();

  useEffect(() => { load.run(async () => setKyc(await callKyc<KycStatus>(pair!, "status"))); }, [pair]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="wrap section" style={{ maxWidth: 640 }}>
      <h1>Verify your identity</h1>
      <p className="muted">Nigerian law requires us to check who you are before you trade. Once you're verified, we send <strong>0.01 UCN</strong> to your wallet to cover your first network fees.</p>

      {load.error && <p className="error" role="alert">{load.error}</p>}
      {!kyc && !load.error && <p className="muted">Checking your status…</p>}
      {kyc?.status === "pending" && <div className="notice">Thanks. Your details are being reviewed, usually within 48 hours.</div>}
      {kyc?.status === "verified" && <div className="notice">You're verified ✓ {kyc.topup_status === "sent" ? "Your 0.01 UCN fee credit has been sent." : "Your 0.01 UCN fee credit is on its way."}</div>}
      {kyc?.status === "rejected" && <div className="notice warn">We couldn't verify you: {kyc.reject_reason}. Please fix this and send again.</div>}

      {(kyc?.status === "none" || kyc?.status === "rejected") && (
        <form className="card pad" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); tx.run(async () => {
          const data = { ...f, idPhoto: await toJpeg(idPhoto!), selfie: await toJpeg(selfie!) };
          await callKyc(pair!, "submit", data);
          setKyc(await callKyc<KycStatus>(pair!, "status"));
          refreshKyc();
        }); }}>
          <div className="field"><label htmlFor="k-name">Full name (as on your ID)</label><input id="k-name" required autoComplete="name" value={f.fullName} onChange={set("fullName")} /></div>
          <div className="row">
            <div className="field"><label htmlFor="k-dob">Date of birth</label><input id="k-dob" type="date" required value={f.dateOfBirth} onChange={set("dateOfBirth")} /></div>
            <div className="field"><label htmlFor="k-phone">Phone number</label><input id="k-phone" type="tel" required autoComplete="tel" placeholder="0803 123 4567" value={f.phone} onChange={set("phone")} /></div>
          </div>
          <div className="field"><label htmlFor="k-nin">NIN (11 digits)</label><input id="k-nin" required inputMode="numeric" pattern="\d{11}" title="11 digits" autoComplete="off" value={f.nin} onChange={set("nin")} /></div>
          <div className="field"><label htmlFor="k-id">Photo of your ID (NIN slip, driver's licence, passport or voter's card)</label>
            <input id="k-id" type="file" accept="image/*" required onChange={(e) => setIdPhoto(e.target.files?.[0] ?? null)} /></div>
          <div className="field"><label htmlFor="k-selfie">A selfie holding the same ID</label>
            <input id="k-selfie" type="file" accept="image/*" capture="user" required onChange={(e) => setSelfie(e.target.files?.[0] ?? null)} /></div>
          <label className="small" style={{ display: "flex", gap: 8, marginBottom: 14 }}>
            <input type="checkbox" required style={{ width: "auto" }} /> I agree that U-Exchange may store and check these details to verify my identity, as required by law. They are never shown to other users.
          </label>
          {tx.error && <p className="error" role="alert">{tx.error}</p>}
          <button className="btn block" disabled={tx.busy}>{tx.busy ? "Sending securely…" : "Send for verification"}</button>
        </form>
      )}
    </div>
  );
}
