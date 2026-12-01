"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { Status } from "@/components/bits.tsx";
import { useTx } from "@/components/useTx.ts";
import { coinOf, networkById } from "@/lib/networks.ts";
import { escrowAbi, write } from "@/lib/tx.ts";
import { formatAmount, formatKobo } from "@/lib/units.ts";
import { callKyc, fileToDataUrl, toJpeg } from "@/lib/kyc.ts";
import { EVIDENCE, evidenceLabel } from "@/lib/evidence.ts";

export default function TradePage() {
  return <WalletGate><TradeView /></WalletGate>;
}

function TradeView() {
  const { chain, id } = useParams<{ chain: string; id: string }>();
  const { trades, address, account, now, refresh } = useApp();
  const tx = useTx();
  const [evidenceCount, setEvidenceCount] = useState(0);
  const n = networkById(Number(chain));
  const t = trades.find((x) => x.chainId === Number(chain) && x.id === Number(id));
  if (!n || !t) return <div className="wrap section"><h1>Trade #{id}</h1><p className="muted">Loading from the blockchain… If this doesn't appear, the trade doesn't exist.</p><Link href="/">Back to dashboard</Link></div>;
  const coin = coinOf(n, t.token)!;
  const amountText = `${formatAmount(t.amount, coin.decimals)} ${coin.symbol}`;

  const role = t.buyer === address ? "buyer" : t.seller === address ? "seller" : null;
  const left = Math.max(0, t.deadline - now);
  const expired = now > t.deadline;
  const act = (name: "markPaid" | "release" | "cancelTrade" | "dispute", ok: string, ask?: string) => () => {
    if (ask && !confirm(ask)) return;
    tx.run(async () => { await write(account!, n, n.escrow, escrowAbi, name, [BigInt(t.id)]); refresh(); }, ok);
  };

  return (
    <div className="wrap section" style={{ maxWidth: 720 }}>
      <p className="small"><Link href="/">← Dashboard</Link></p>
      <h1>Trade #{t.id} <Status s={t.status} /></h1>
      {!role && <p className="notice warn">You're not part of this trade.</p>}

      <div className="card pad" style={{ marginBottom: 16 }}>
        <table className="costs"><tbody>
          <tr><td>Coin</td><td>{amountText} on {n.chain.name}</td></tr>
          <tr><td>Naira to pay</td><td><strong>{formatKobo(t.nairaKobo)}</strong></td></tr>
          <tr><td>Trading fee</td><td>₦0.00 (free during launch)</td></tr>
          <tr><td>You are</td><td>{role ?? "viewer"}</td></tr>
          {t.status === "Open" && <tr><td>Time left to pay</td><td>{expired ? "Expired" : `${Math.floor(left / 60)} min ${left % 60}s`}</td></tr>}
        </tbody></table>
      </div>

      {role && t.status === "Open" && role === "buyer" && <div className="card pad" style={{ marginBottom: 16 }}>
        <h2>1. Pay the seller</h2>
        <p>Send exactly <strong>{formatKobo(t.nairaKobo)}</strong> from a bank account in your own name.</p>
        <SellerBank chainId={n.chain.id} tradeId={t.id} />
        <h2 style={{ marginTop: 16 }}>2. Tell the seller you've paid</h2>
        <div className="row">
          <button className="btn" disabled={tx.busy || expired} onClick={act("markPaid", "Marked as paid. The seller will now check their bank and release your coins.", "Only confirm after the money has left your account. Marking paid without paying can get your account banned. Continue?")}>I've paid</button>
          <button className="btn ghost" disabled={tx.busy} onClick={act("cancelTrade", "Trade cancelled.", "Cancel this trade? Don't cancel if you already sent money.")}>Cancel trade</button>
        </div>
      </div>}

      {role === "seller" && (t.status === "Open" || t.status === "Paid") && <div className="card pad" style={{ marginBottom: 16 }}>
        <h2>{t.status === "Paid" ? "The buyer says they've paid" : "Waiting for the buyer's payment"}</h2>
        <p>Check your <strong>bank app</strong> for <strong>{formatKobo(t.nairaKobo)}</strong>. Don't trust screenshots or SMS alerts: they can be faked.</p>
        <div className="row">
          <button className="btn" disabled={tx.busy} onClick={act("release", "Coins released to the buyer. Trade complete.", `Release ${amountText} to the buyer? Only do this after ${formatKobo(t.nairaKobo)} is in your bank account. This can't be undone.`)}>I received the money: release coins</button>
          {t.status === "Open" && expired && <button className="btn ghost" disabled={tx.busy} onClick={act("cancelTrade", "Trade cancelled. Your coins are back on offer.")}>Cancel (buyer didn't pay)</button>}
        </div>
      </div>}

      {role && t.status === "Paid" && <div className="card pad" style={{ marginBottom: 16 }}>
        <h2>Problem?</h2>
        <p className="small">If the money hasn't arrived or the seller won't release, open a dispute. Three U-Exchange arbiters review the evidence, and 2 of 3 must agree on who gets the coins.</p>
        <Evidence chainId={n.chain.id} tradeId={t.id} onCount={setEvidenceCount} />
        <button className="btn danger" style={{ marginTop: 12 }} disabled={tx.busy || evidenceCount === 0} onClick={act("dispute", "Dispute opened. The arbiters will review your evidence.", "Open a dispute for this trade?")}>Open dispute</button>
        {evidenceCount === 0 && <p className="small muted">Add at least one piece of evidence first.</p>}
      </div>}

      {t.status === "Disputed" && <p className="notice warn">This trade is in dispute. The arbiters are reviewing it, and the coins stay locked until they decide.</p>}
      {t.status === "Disputed" && role && <div className="card pad" style={{ marginBottom: 16 }}><h2>Add more evidence</h2><Evidence chainId={n.chain.id} tradeId={t.id} onCount={setEvidenceCount} /></div>}
      {t.status === "Released" && <p className="notice">Complete: {amountText} went to the buyer.</p>}
      {(t.status === "Cancelled" || t.status === "Refunded") && <p className="notice">This trade was {t.status.toLowerCase()}. The coins went back to the seller.</p>}

      {tx.done && <p className="notice" role="status">{tx.done}</p>}
      {tx.error && <p className="error" role="alert">{tx.error}</p>}
    </div>
  );
}

/** The seller's payout account. The server checks on the blockchain that you are this open trade's buyer. */
function SellerBank({ chainId, tradeId }: { chainId: number; tradeId: number }) {
  const { account } = useApp();
  const [bank, setBank] = useState<{ bank_name: string; account_number: string; account_name: string } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { callKyc<NonNullable<typeof bank>>(account!, "trade_bank", { chainId, tradeId }).then(setBank, (e) => setErr(e.message)); }, [account, chainId, tradeId]);
  if (err) return <p className="notice warn">{err}</p>;
  if (!bank) return <p className="muted small">Loading the seller's account…</p>;
  return (
    <table className="costs" style={{ marginBottom: 8 }}><tbody>
      <tr><td>Bank</td><td><strong>{bank.bank_name}</strong></td></tr>
      <tr><td>Account number</td><td className="mono"><strong>{bank.account_number}</strong></td></tr>
      <tr><td>Account name</td><td>{bank.account_name} <span className="pill Released">matches verified ID</span></td></tr>
    </tbody></table>
  );
}

/** Upload and list your own evidence for this trade (private: only you and the arbiters see it). */
function Evidence({ chainId, tradeId, onCount }: { chainId: number; tradeId: number; onCount: (n: number) => void }) {
  const { account } = useApp();
  const [items, setItems] = useState<{ id: string; kind: string; note: string | null; url?: string }[]>([]);
  const [kind, setKind] = useState("bank_statement");
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const tx = useTx();
  const load = () => callKyc<typeof items>(account!, "evidence_list", { chainId, tradeId }).then((r) => { setItems(r); onCount(r.length); }, () => {});
  useEffect(() => { load(); }, [tradeId]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <p className="small"><strong>What counts as evidence:</strong></p>
      <ul className="small">{EVIDENCE.map((e) => <li key={e.kind}>{e.label}: <strong>{e.strength}</strong></li>)}</ul>
      {items.length > 0 && <ul className="list-check small">{items.map((i) => <li key={i.id}><a href={i.url} target="_blank" rel="noreferrer">{evidenceLabel(i.kind)}</a>{i.note ? `: ${i.note}` : ""}</li>)}</ul>}
      <form className="row" style={{ alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); tx.run(async () => {
        const data = file!.type === "application/pdf" ? await fileToDataUrl(file!) : await toJpeg(file!);
        await callKyc(account!, "evidence_add", { chainId, tradeId, kind, note, file: data });
        setFile(null); setNote(""); (e.target as HTMLFormElement).reset();
        await load();
      }, "Evidence added."); }}>
        <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`ev-kind-${tradeId}`}>Type</label>
          <select id={`ev-kind-${tradeId}`} value={kind} onChange={(e) => setKind(e.target.value)}>{EVIDENCE.map((e) => <option key={e.kind} value={e.kind}>{e.label}</option>)}</select></div>
        <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`ev-file-${tradeId}`}>File (PDF or photo, max 5 MB)</label>
          <input id={`ev-file-${tradeId}`} type="file" accept="application/pdf,image/*" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`ev-note-${tradeId}`}>Note (optional)</label>
          <input id={`ev-note-${tradeId}`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. reference 0123456789" /></div>
        <button className="btn secondary" style={{ flex: "0 0 auto" }} disabled={tx.busy || !file}>{tx.busy ? "Uploading…" : "Add evidence"}</button>
      </form>
      {tx.error && <p className="error" role="alert">{tx.error}</p>}
      {tx.done && <p className="small" role="status">{tx.done}</p>}
    </div>
  );
}
