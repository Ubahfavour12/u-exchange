"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { useTx } from "@/components/useTx.ts";
import { callKyc } from "@/lib/kyc.ts";

type Bank = { bank_name: string; account_number: string; account_name: string };

// Common Nigerian banks; "Other" lets people type theirs.
const BANKS = ["Access Bank", "Fidelity Bank", "First Bank", "FCMB", "GTBank", "Kuda", "Moniepoint", "OPay", "PalmPay", "Polaris Bank",
  "Stanbic IBTC", "Sterling Bank", "UBA", "Union Bank", "Wema Bank", "Zenith Bank"];

export default function BankPage() {
  return <WalletGate><BankForm /></WalletGate>;
}

function BankForm() {
  const { account, kyc } = useApp();
  const [saved, setSaved] = useState<Bank | null | undefined>(undefined);
  const [f, setF] = useState({ bankName: "", other: "", accountNumber: "", accountName: "" });
  const tx = useTx();
  useEffect(() => { if (account && kyc?.status === "verified") callKyc<Bank | null>(account, "bank_get").then(setSaved, () => setSaved(null)); }, [account, kyc?.status]);

  if (kyc && kyc.status !== "verified") return <div className="wrap section" style={{ maxWidth: 560 }}><h1>Bank account</h1>
    <p className="notice warn">Verify your identity first: the account name must match your verified name. <Link href="/verify">Verify now →</Link></p></div>;

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      <h1>Bank account</h1>
      <p className="muted">Where buyers send naira when you sell. Only the buyer of one of your open trades can see it. The account must be in your own verified name.</p>
      {saved && <div className="card pad" style={{ marginBottom: 16 }}>
        <div className="muted small">Current account</div>
        <strong>{saved.bank_name}</strong> · {saved.account_number} · {saved.account_name}
      </div>}
      <form className="card pad" onSubmit={(e) => { e.preventDefault(); tx.run(async () => {
        const data = { bankName: f.bankName === "Other" ? f.other : f.bankName, accountNumber: f.accountNumber, accountName: f.accountName };
        await callKyc(account!, "bank_save", data);
        setSaved(await callKyc<Bank | null>(account!, "bank_get"));
      }, "Bank account saved."); }}>
        <h2>{saved ? "Change account" : "Add account"}</h2>
        <div className="field"><label htmlFor="b-bank">Bank</label>
          <select id="b-bank" required value={f.bankName} onChange={set("bankName")}>
            <option value="">Choose…</option>{BANKS.map((b) => <option key={b}>{b}</option>)}<option>Other</option>
          </select></div>
        {f.bankName === "Other" && <div className="field"><label htmlFor="b-other">Bank name</label><input id="b-other" required value={f.other} onChange={set("other")} /></div>}
        <div className="field"><label htmlFor="b-num">Account number (10 digits)</label>
          <input id="b-num" required inputMode="numeric" pattern="\d{10}" title="10 digits" autoComplete="off" value={f.accountNumber} onChange={set("accountNumber")} /></div>
        <div className="field"><label htmlFor="b-name">Account name (as your bank shows it)</label>
          <input id="b-name" required value={f.accountName} onChange={set("accountName")} /></div>
        {tx.error && <p className="error" role="alert">{tx.error}</p>}
        {tx.done && <p className="notice" role="status">{tx.done}</p>}
        <button className="btn block" disabled={tx.busy}>{tx.busy ? "Saving…" : "Save bank account"}</button>
      </form>
    </div>
  );
}
