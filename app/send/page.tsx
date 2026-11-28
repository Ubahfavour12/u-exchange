"use client";
import { useState } from "react";
import { decodeAddress } from "@polkadot/util-crypto";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { useTx } from "@/components/useTx.ts";
import { getApi, submit } from "@/lib/chain.ts";
import { FEE_RESERVE, formatUcn, parseUcn, spendable } from "@/lib/units.ts";

export default function SendPage() {
  return <WalletGate><Send /></WalletGate>;
}

const validAddress = (a: string) => { try { decodeAddress(a.trim()); return true; } catch { return false; } };

function Send() {
  const { pair, free, address } = useApp();
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [review, setReview] = useState<{ fee: bigint } | null>(null);
  const tx = useTx();
  const units = parseUcn(amount);
  const problem = !to ? "" : !validAddress(to) ? "That isn't a valid uchain address." : to.trim() === address ? "That's your own address." :
    amount && (units === null || units === 0n) ? "Enter an amount like 10 or 2.5." : units && units > spendable(free) ? `More than you can send: ${formatUcn(FEE_RESERVE)} UCN is kept for network fees.` : "";

  const build = async () => (await getApi()).tx.balances.transferKeepAlive(to.trim(), units!);

  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      <h1>Send UCN</h1>
      <p className="muted">You can send: {formatUcn(spendable(free))} UCN ({formatUcn(FEE_RESERVE)} UCN kept for network fees)</p>
      {!review ? (
        <form className="card pad" onSubmit={(e) => { e.preventDefault(); tx.run(async () => {
          const info = await (await build()).paymentInfo(pair!);
          setReview({ fee: BigInt(info.partialFee.toString()) });
        }); }}>
          <div className="field"><label htmlFor="to">Recipient's uchain address</label><input id="to" className="mono" required autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="field"><label htmlFor="amt">Amount (UCN)</label><input id="amt" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></div>
          {problem && <p className="error" role="alert">{problem}</p>}
          {tx.error && <p className="error" role="alert">{tx.error}</p>}
          <button className="btn block" disabled={!!problem || !units || tx.busy}>{tx.busy ? "Checking…" : "Review"}</button>
        </form>
      ) : tx.done ? (
        <div className="card pad"><h2>Sent ✓</h2><p>{amount} UCN is on its way to <span className="mono">{to}</span>.</p>
          <button className="btn" onClick={() => { setReview(null); setTo(""); setAmount(""); tx.run(async () => {}); }}>Send more</button></div>
      ) : (
        <div className="card pad">
          <h2>Check before sending</h2>
          <table className="costs"><tbody>
            <tr><td>To</td><td className="mono">{to}</td></tr>
            <tr><td>Amount</td><td>{formatUcn(units!)} UCN</td></tr>
            <tr><td>Network fee</td><td>{formatUcn(review.fee, 6)} UCN</td></tr>
          </tbody></table>
          <p className="notice warn" style={{ marginTop: 12 }}>Blockchain transfers can't be reversed. Check the address.</p>
          {tx.error && <p className="error" role="alert">{tx.error}</p>}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn ghost" onClick={() => setReview(null)}>Back</button>
            <button className="btn" disabled={tx.busy} onClick={() => tx.run(async () => { await submit(await build(), pair!); }, "sent")}>{tx.busy ? "Sending…" : "Send now"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
