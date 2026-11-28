"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { CopyAddress, Status, short } from "@/components/bits.tsx";
import { useTx } from "@/components/useTx.ts";
import { getApi, submit } from "@/lib/chain.ts";
import { devFaucetPair, forgetWallet } from "@/lib/wallet.ts";
import { callKyc, type KycStatus } from "@/lib/kyc.ts";
import { FEE_RESERVE, UNIT, formatKobo, formatUcn, nairaForKobo, spendable } from "@/lib/units.ts";

export default function Dashboard() {
  return <WalletGate><Home /></WalletGate>;
}

function Home() {
  const { address, pair, free, held, offers, trades, isDev, setWallet } = useApp();
  const [kyc, setKyc] = useState<KycStatus["status"] | null>(null);
  useEffect(() => { callKyc<KycStatus>(pair!, "status").then((s) => setKyc(s.status), () => setKyc(null)); }, [pair]);
  const tx = useTx();
  const me = address!;
  const total = spendable(free) + held; // fee reserve is not money to cash out
  const best = offers[0]?.priceKobo;
  const mine = trades.filter((t) => t.buyer === me || t.seller === me);
  const myOffers = offers.filter((o) => o.seller === me);
  const active = mine.filter((t) => ["Open", "Paid", "Disputed"].includes(t.status));

  return (
    <div className="wrap section">
      <h1>Dashboard</h1>
      <div className="grid" style={{ marginBottom: 24 }}>
        <div className="card pad"><div className="muted small">Available</div><div className="stat">{formatUcn(free)} UCN</div>
          {free > 0n && <div className="muted small">{formatUcn(FEE_RESERVE)} UCN of this is kept for network fees.</div>}</div>
        <div className="card pad"><div className="muted small">In escrow (P2P)</div><div className="stat">{formatUcn(held)} UCN</div></div>
        <div className="card pad"><div className="muted small">Estimated value</div>
          <div className="stat">{best ? formatKobo(nairaForKobo(total, best)) : "—"}</div>
          <div className="muted small">{best ? `at the best P2P price, ${formatKobo(best)} per UCN` : "No P2P offers yet"}</div></div>
      </div>

      {kyc && kyc !== "verified" && <div className="notice warn" style={{ marginBottom: 24 }}>
        {kyc === "pending" ? "Your identity check is being reviewed." : <>Verify your identity to trade P2P and get a free 0.01 UCN fee credit. <Link href="/verify">Verify now →</Link></>}
      </div>}

      {active.length > 0 && <div className="notice" style={{ marginBottom: 24 }}>
        You have {active.length} active trade{active.length > 1 ? "s" : ""}. <Link href={`/trades/${active[0].id}`}>Open the latest →</Link>
      </div>}

      <div className="row" style={{ marginBottom: 24 }}>
        <Link className="btn" href="/p2p">Buy UCN with naira</Link>
        <Link className="btn secondary" href="/p2p?tab=sell">Sell UCN</Link>
        <Link className="btn secondary" href="/send">Send</Link>
        <Link className="btn secondary" href="/receive">Receive</Link>
      </div>

      <h2>Your wallet address</h2>
      <div className="card pad" style={{ marginBottom: 24 }}>
        <CopyAddress address={me} />
        {isDev && <div style={{ marginTop: 12 }}>
          <button className="btn secondary" disabled={tx.busy} onClick={() => tx.run(async () => {
            const api = await getApi();
            await submit(api.tx.balances.transferKeepAlive(me, 100n * UNIT), await devFaucetPair());
          }, "100 test UCN sent to your wallet.")}>{tx.busy ? "Sending…" : "Get 100 test UCN"}</button>
          {tx.done && <span className="small" style={{ marginLeft: 8 }}>{tx.done}</span>}
          {tx.error && <p className="error" role="alert">{tx.error}</p>}
        </div>}
      </div>

      <h2>Your trades</h2>
      <div className="card" style={{ overflowX: "auto", marginBottom: 24 }}>
        {mine.length === 0 ? <p className="muted" style={{ padding: 16 }}>No trades yet.</p> :
          <table className="table"><thead><tr><th>#</th><th>Side</th><th>UCN</th><th>Naira</th><th>Status</th><th>With</th></tr></thead><tbody>
            {mine.map((t) => <tr key={t.id}>
              <td><Link href={`/trades/${t.id}`}>#{t.id}</Link></td>
              <td>{t.buyer === me ? "Buy" : "Sell"}</td>
              <td>{formatUcn(t.amount)}</td>
              <td>{formatKobo(t.nairaKobo)}</td>
              <td><Status s={t.status} /></td>
              <td className="mono">{short(t.buyer === me ? t.seller : t.buyer)}</td>
            </tr>)}
          </tbody></table>}
      </div>

      <h2>Your offers</h2>
      <div className="card" style={{ overflowX: "auto", marginBottom: 24 }}>
        {myOffers.length === 0 ? <p className="muted" style={{ padding: 16 }}>No open offers. <Link href="/p2p?tab=sell">Sell UCN</Link></p> :
          <table className="table"><thead><tr><th>#</th><th>Left</th><th>Price per UCN</th><th>Min trade</th></tr></thead><tbody>
            {myOffers.map((o) => <tr key={o.id}><td>#{o.id}</td><td>{formatUcn(o.remaining)} UCN</td><td>{formatKobo(o.priceKobo)}</td><td>{formatUcn(o.minTrade)} UCN</td></tr>)}
          </tbody></table>}
      </div>

      <div className="row">
        <button className="btn ghost" onClick={() => setWallet(me, null)}>Lock wallet</button>
        <button className="btn ghost" onClick={() => {
          if (confirm("Remove this wallet from this device? You'll need your 12-word recovery phrase to get it back.")) { forgetWallet(); setWallet(null, null); }
        }}>Remove from this device</button>
      </div>
    </div>
  );
}
