"use client";
import { useState } from "react";
import { encodeFunctionData, getAddress, isAddress, type Address } from "viem";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { CoinPicker, NoNetworks, firstPick, type Pick } from "@/components/CoinPicker.tsx";
import { useTx } from "@/components/useTx.ts";
import { clientFor, erc20Abi, sendNative, write } from "@/lib/tx.ts";
import { formatAmount, parseAmount } from "@/lib/units.ts";

export default function SendPage() {
  return <WalletGate><Send /></WalletGate>;
}

function Send() {
  const { account, address, balances, refresh } = useApp();
  const [pick, setPick] = useState<Pick | null>(firstPick);
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [fee, setFee] = useState<bigint | null>(null);
  const tx = useTx();
  if (!pick) return <div className="wrap section"><h1>Send</h1><NoNetworks /></div>;

  const { network: n, coin: c } = pick;
  const native = n.coins[0];
  const units = parseAmount(amount, c.decimals);
  const bal = balances[n.chain.id]?.[c.symbol] ?? 0n;
  const problem = !to ? "" : !isAddress(to.trim()) ? "That isn't a valid wallet address." : getAddress(to.trim()) === address ? "That's your own address." :
    amount && (units === null || units === 0n) ? "Enter an amount like 10 or 2.5." : units && units > bal ? "More than your balance." : "";

  const review = () => tx.run(async () => {
    const pub = clientFor(n);
    const dest = getAddress(to.trim());
    const gas = c.address
      ? await pub.estimateGas({ account: account!, to: c.address, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [dest, units!] }) })
      : await pub.estimateGas({ account: account!, to: dest, value: units! });
    setFee(gas * (await pub.getGasPrice()));
  });
  const send = () => tx.run(async () => {
    const dest = getAddress(to.trim()) as Address;
    if (c.address) await write(account!, n, c.address, erc20Abi, "transfer", [dest, units!]);
    else await sendNative(account!, n, dest, units!);
    refresh();
  }, "sent");

  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      <h1>Send</h1>
      {fee === null ? (
        <form className="card pad" onSubmit={(e) => { e.preventDefault(); review(); }}>
          <CoinPicker value={pick} onChange={(p) => { setPick(p); setAmount(""); }} id="send" />
          <p className="small muted">Balance: {formatAmount(bal, c.decimals)} {c.symbol} on {n.chain.name}</p>
          <div className="field"><label htmlFor="to">Recipient's address on {n.chain.name}</label><input id="to" className="mono" required autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x…" /></div>
          <div className="field"><label htmlFor="amt">Amount ({c.symbol})</label><input id="amt" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" /></div>
          {problem && <p className="error" role="alert">{problem}</p>}
          {tx.error && <p className="error" role="alert">{tx.error}</p>}
          <button className="btn block" disabled={!!problem || !units || tx.busy}>{tx.busy ? "Checking…" : "Review"}</button>
        </form>
      ) : tx.done ? (
        <div className="card pad"><h2>Sent ✓</h2><p>{amount} {c.symbol} is on its way on {n.chain.name}.</p>
          <button className="btn" onClick={() => { setFee(null); setTo(""); setAmount(""); }}>Send more</button></div>
      ) : (
        <div className="card pad">
          <h2>Check before sending</h2>
          <table className="costs"><tbody>
            <tr><td>Network</td><td><strong>{n.chain.name}</strong></td></tr>
            <tr><td>To</td><td className="mono">{to}</td></tr>
            <tr><td>Amount</td><td>{formatAmount(units!, c.decimals)} {c.symbol}</td></tr>
            <tr><td>Network fee (estimate)</td><td>{formatAmount(fee, native.decimals, 8)} {native.symbol}</td></tr>
          </tbody></table>
          <p className="notice warn" style={{ marginTop: 12 }}>Crypto transfers can't be reversed. Check the address, and that the recipient uses {n.chain.name}: coins sent on the wrong network can be lost.</p>
          {tx.error && <p className="error" role="alert">{tx.error}</p>}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn ghost" onClick={() => setFee(null)}>Back</button>
            <button className="btn" disabled={tx.busy} onClick={send}>{tx.busy ? "Sending…" : "Send now"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
