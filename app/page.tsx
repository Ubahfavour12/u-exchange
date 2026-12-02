"use client";
import Link from "next/link";
import type { Address } from "viem";
import { useApp, type Trade } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { CopyAddress, Status, short } from "@/components/bits.tsx";
import { NoNetworks } from "@/components/CoinPicker.tsx";
import { useTx } from "@/components/useTx.ts";
import { forgetWallet, localFaucet, storedAddress } from "@/lib/wallet.ts";
import { NETWORKS, coinOf, isTestNetwork, networkById } from "@/lib/networks.ts";
import { mintAbi, sendNative, write } from "@/lib/tx.ts";
import { formatAmount, formatKobo } from "@/lib/units.ts";

export default function Dashboard() {
  return <WalletGate><Home /></WalletGate>;
}

/** "12.5 USDT on Ethereum" for a trade or offer. */
export function coinLabel(chainId: number, token: Address, amount: bigint) {
  const n = networkById(chainId);
  const c = n && coinOf(n, token);
  return c ? `${formatAmount(amount, c.decimals)} ${c.symbol}` : "?";
}

function Home() {
  const { address, account, balances, offers, trades, setWallet, kyc: k, refresh } = useApp();
  const kyc = k?.status;
  const tx = useTx();
  const me = address!;
  const mine = trades.filter((t) => t.buyer === me || t.seller === me);
  const myOffers = offers.filter((o) => o.seller === me);
  const active = mine.filter((t) => ["Open", "Paid", "Disputed"].includes(t.status));
  const tradeLink = (t: Trade) => `/trades/${t.chainId}/${t.id}`;

  // Test networks only: fill the wallet with play coins.
  const getTestCoins = () => tx.run(async () => {
    for (const n of NETWORKS.filter(isTestNetwork)) {
      const local = n.chain.id === 31337;
      const minter = local ? localFaucet() : account!;
      if (local) await sendNative(minter, n, me, 10n * 10n ** 18n);
      for (const c of n.coins.filter((c) => c.test && c.address)) await write(minter, n, c.address!, mintAbi, "mint", [me, 1000n * 10n ** BigInt(c.decimals)]);
    }
    refresh();
  }, "Test coins sent to your wallet.");

  return (
    <div className="wrap section">
      <h1>Dashboard</h1>
      {!NETWORKS.length && <NoNetworks />}

      {kyc && kyc !== "verified" && <div className="notice warn" style={{ marginBottom: 24 }}>
        {kyc === "pending" ? "Your identity check is being reviewed." : <>Verify your identity to trade P2P. <Link href="/verify">Verify now →</Link></>}
      </div>}
      {active.length > 0 && <div className="notice" style={{ marginBottom: 24 }}>
        You have {active.length} active trade{active.length > 1 ? "s" : ""}. <Link href={tradeLink(active[0])}>Open the latest →</Link>
      </div>}

      <div className="row" style={{ marginBottom: 24 }}>
        <Link className="btn" href="/p2p">Buy crypto with naira</Link>
        <Link className="btn secondary" href="/p2p?tab=sell">Sell crypto</Link>
        <Link className="btn secondary" href="/send">Send</Link>
        <Link className="btn secondary" href="/receive">Receive</Link>
      </div>

      <h2>Your coins</h2>
      <div className="card" style={{ overflowX: "auto", marginBottom: 24 }}>
        <table className="table"><thead><tr><th>Coin</th><th>Network</th><th>Balance</th></tr></thead><tbody>
          {NETWORKS.flatMap((n) => n.coins.map((c) => (
            <tr key={`${n.chain.id}-${c.symbol}`}>
              <td><strong>{c.symbol}</strong>{c.test && <span className="muted small"> (test)</span>}</td>
              <td>{n.chain.name}</td>
              <td className="mono">{balances[n.chain.id]?.[c.symbol] === undefined ? "…" : formatAmount(balances[n.chain.id][c.symbol], c.decimals)}</td>
            </tr>
          )))}
        </tbody></table>
      </div>

      <h2>Your wallet address</h2>
      <div className="card pad" style={{ marginBottom: 24 }}>
        <CopyAddress address={me} />
        <p className="small muted">The same address works on every network listed above. Always check the network before sending.</p>
        {NETWORKS.some(isTestNetwork) && <div style={{ marginTop: 12 }}>
          <button className="btn secondary" disabled={tx.busy} onClick={getTestCoins}>{tx.busy ? "Sending…" : "Get test coins"}</button>
          {tx.done && <span className="small" style={{ marginLeft: 8 }}>{tx.done}</span>}
          {tx.error && <p className="error" role="alert">{tx.error}</p>}
        </div>}
      </div>

      <h2>Your trades</h2>
      <div className="card" style={{ overflowX: "auto", marginBottom: 24 }}>
        {mine.length === 0 ? <p className="muted" style={{ padding: 16 }}>No trades yet.</p> :
          <table className="table"><thead><tr><th>#</th><th>Side</th><th>Coin</th><th>Naira</th><th>Status</th><th>With</th></tr></thead><tbody>
            {mine.map((t) => <tr key={`${t.chainId}-${t.id}`}>
              <td><Link href={tradeLink(t)}>#{t.id}</Link></td>
              <td>{t.buyer === me ? "Buy" : "Sell"}</td>
              <td>{coinLabel(t.chainId, t.token, t.amount)} <span className="muted small">{networkById(t.chainId)?.chain.name}</span></td>
              <td>{formatKobo(t.nairaKobo)}</td>
              <td><Status s={t.status} /></td>
              <td className="mono">{short(t.buyer === me ? t.seller : t.buyer)}</td>
            </tr>)}
          </tbody></table>}
      </div>

      <h2>Your offers</h2>
      <div className="card" style={{ overflowX: "auto", marginBottom: 24 }}>
        {myOffers.length === 0 ? <p className="muted" style={{ padding: 16 }}>No open offers. <Link href="/p2p?tab=sell">Sell crypto</Link></p> :
          <table className="table"><thead><tr><th>Left</th><th>Network</th><th>Price</th></tr></thead><tbody>
            {myOffers.map((o) => <tr key={`${o.chainId}-${o.id}`}>
              <td>{coinLabel(o.chainId, o.token, o.remaining)}</td><td>{networkById(o.chainId)?.chain.name}</td><td>{formatKobo(o.priceKobo)} each</td>
            </tr>)}
          </tbody></table>}
      </div>

      <div className="row">
        {account?.type === "json-rpc"
          ? <button className="btn ghost" onClick={() => setWallet(storedAddress() as Address | null, null)}>Disconnect wallet</button>
          : <button className="btn ghost" onClick={() => setWallet(me, null)}>Lock wallet</button>}
        {account?.type === "local" && <button className="btn ghost" onClick={() => {
          if (confirm("Remove this wallet from this device? You'll need your 12-word recovery phrase to get it back.")) { forgetWallet(); setWallet(null, null); }
        }}>Remove from this device</button>}
      </div>
    </div>
  );
}
