"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { parseEventLogs } from "viem";
import { useApp, type Offer } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { short } from "@/components/bits.tsx";
import { CoinPicker, NoNetworks, firstPick, type Pick } from "@/components/CoinPicker.tsx";
import { useTx } from "@/components/useTx.ts";
import { callKyc } from "@/lib/kyc.ts";
import { clientFor, erc20Abi, escrowAbi, write } from "@/lib/tx.ts";
import { formatAmount, formatKobo, nairaForKobo, parseAmount, parseNairaToKobo } from "@/lib/units.ts";

export default function P2pPage() {
  return <WalletGate><Suspense><P2p /></Suspense></WalletGate>;
}

function P2p() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = sp.get("tab") === "sell" ? "sell" : "buy";
  const [pick, setPick] = useState<Pick | null>(firstPick);
  return (
    <div className="wrap section">
      <h1>P2P: trade crypto for naira</h1>
      <p className="muted">The seller's coins are locked in an escrow contract on the blockchain. You pay naira by bank transfer, and the seller releases the coins. If something goes wrong, open a dispute.</p>
      <p className="notice"><strong>Trading fee: 0%, free during launch.</strong> Later 0.5%, paid by sellers only. Buyers always trade free.</p>
      <VerifiedNote />
      {!pick ? <NoNetworks /> : <>
        <CoinPicker value={pick} onChange={setPick} id="p2p" />
        <div className="row" role="tablist" style={{ margin: "8px 0 16px", gap: 8 }}>
          {(["buy", "sell"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`btn ${tab === t ? "" : "ghost"}`} style={{ flex: "0 0 auto" }}
              onClick={() => router.replace(t === "sell" ? "/p2p?tab=sell" : "/p2p")}>{t === "buy" ? `Buy ${pick.coin.symbol}` : `Sell ${pick.coin.symbol}`}</button>
          ))}
        </div>
        {tab === "buy" ? <Buy pick={pick} /> : <Sell pick={pick} />}
      </>}
    </div>
  );
}

/** Shows why trading is blocked, if it is. */
function VerifiedNote() {
  const { kyc } = useApp();
  if (kyc?.status === "verified") return <p className="small muted">Your limit: <strong>{formatKobo(BigInt(kyc.limit_kobo))}</strong> per trade.</p>;
  return <p className="notice warn">{!kyc ? "Checking your verification…" : kyc.status === "pending"
    ? "Your identity check is being reviewed. You can trade once you're verified."
    : <>You must verify your identity before you can buy or sell. <Link href="/verify">Verify now →</Link></>}</p>;
}

const sameCoin = (o: Offer, p: Pick) => o.chainId === p.network.chain.id && o.token.toLowerCase() === (p.coin.address ?? "0x0000000000000000000000000000000000000000").toLowerCase();

function Buy({ pick }: { pick: Pick }) {
  const { offers, address, kyc, account } = useApp();
  const [open, setOpen] = useState<number | null>(null);
  const [sellerLimits, setSellerLimits] = useState<Record<string, number>>({});
  const list = offers.filter((o) => o.seller !== address && sameCoin(o, pick));
  const sellers = [...new Set(list.map((o) => o.seller))].sort().join(",");
  useEffect(() => {
    if (sellers && account) callKyc<Record<string, number>>(account, "limits", { wallets: sellers.split(",") }).then(setSellerLimits, () => {});
  }, [sellers, account]);
  const verified = kyc?.status === "verified";
  const c = pick.coin;
  // A trade can't exceed the buyer's or the seller's per-trade limit.
  const maxFor = (o: Offer) => Math.min(kyc?.limit_kobo ?? 0, sellerLimits[o.seller] ?? 0);
  return (
    <div className="card" style={{ overflowX: "auto" }}>
      {list.length === 0 ? <p className="muted" style={{ padding: 16 }}>No {c.symbol} offers on {pick.network.chain.name} yet.</p> :
        <table className="table"><thead><tr><th>Seller</th><th>Price per {c.symbol}</th><th>Available</th><th>Min per trade</th><th>Max per trade</th><th></th></tr></thead><tbody>
          {list.map((o) => [
            <tr key={o.id}>
              <td className="mono">{short(o.seller)}</td>
              <td><strong>{formatKobo(o.priceKobo)}</strong></td>
              <td>{formatAmount(o.remaining, c.decimals)} {c.symbol}</td>
              <td>{formatAmount(o.minTrade, c.decimals)} {c.symbol}</td>
              <td>{sellerLimits[o.seller] === 0 ? <span className="muted small">Seller not verified</span> : verified ? formatKobo(BigInt(maxFor(o))) : "—"}</td>
              <td>{verified && maxFor(o) > 0
                ? <button className="btn" onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? "Close" : "Buy"}</button>
                : !verified && <Link className="btn ghost" href="/verify">Verify to buy</Link>}</td>
            </tr>,
            open === o.id && <tr key={`f${o.id}`}><td colSpan={6}><BuyForm offer={o} pick={pick} maxKobo={maxFor(o)} /></td></tr>,
          ])}
        </tbody></table>}
    </div>
  );
}

function BuyForm({ offer, pick, maxKobo }: { offer: Offer; pick: Pick; maxKobo: number }) {
  const { account, refresh } = useApp();
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const tx = useTx();
  const c = pick.coin;
  const units = parseAmount(amount, c.decimals);
  const naira = units ? nairaForKobo(units, offer.priceKobo, c.decimals) : 0n;
  const problem = !amount ? "" : !units ? "Enter an amount like 10 or 2.5." :
    units > offer.remaining ? "More than this offer has." :
    units < offer.minTrade && units !== offer.remaining ? `Minimum is ${formatAmount(offer.minTrade, c.decimals)} ${c.symbol}.` :
    naira === 0n ? "Too small to price in naira." :
    naira > BigInt(maxKobo) ? `Over the limit: at most ${formatKobo(BigInt(maxKobo))} per trade.` : "";
  return (
    <form className="row" style={{ alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); tx.run(async () => {
      const r = await write(account!, pick.network, pick.network.escrow, escrowAbi, "openTrade", [BigInt(offer.id), units!]);
      const [opened] = parseEventLogs({ abi: escrowAbi, logs: r.logs, eventName: "TradeOpened" }) as any[];
      refresh();
      router.push(`/trades/${pick.network.chain.id}/${opened.args.tradeId}`);
    }); }}>
      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`amt${offer.id}`}>{c.symbol} to buy</label>
        <input id={`amt${offer.id}`} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      <div style={{ flex: "1 1 200px" }}>You'll pay <strong>{formatKobo(naira)}</strong> by bank transfer within 30 minutes.</div>
      <button className="btn" style={{ flex: "0 0 auto" }} disabled={!units || !!problem || tx.busy}>{tx.busy ? "Opening…" : "Start trade"}</button>
      {(problem || tx.error) && <p className="error" role="alert" style={{ flexBasis: "100%" }}>{problem || tx.error}</p>}
    </form>
  );
}

function Sell({ pick }: { pick: Pick }) {
  const { account, address, balances, offers, kyc, refresh } = useApp();
  const [bank, setBank] = useState<{ bank_name: string; account_number: string } | null | undefined>(undefined);
  useEffect(() => { if (account && kyc?.status === "verified") callKyc<typeof bank>(account, "bank_get").then(setBank, () => setBank(null)); }, [account, kyc?.status]);
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const [min, setMin] = useState("");
  const tx = useTx();
  const { network: n, coin: c } = pick;
  const bal = balances[n.chain.id]?.[c.symbol] ?? 0n;
  const units = parseAmount(amount, c.decimals);
  const kobo = parseNairaToKobo(price);
  const minUnits = parseAmount(min || "0", c.decimals);
  const limit = BigInt(kyc?.limit_kobo ?? 0);
  const problem = !amount || !price || !min ? "" : !units ? "Enter an amount like 100." : units > bal ? `More than your ${c.symbol} balance.` :
    !c.address && units > bal - bal / 100n ? `Leave a little ${c.symbol} for network fees.` :
    !kobo ? "Enter a price like 1500." : !minUnits ? "Enter a minimum per trade." :
    minUnits > units ? "Minimum trade can't be more than the amount." :
    nairaForKobo(minUnits, kobo, c.decimals) > limit ? `The minimum trade is above your limit of ${formatKobo(limit)} per trade.` : "";
  const mine = offers.filter((o) => o.seller === address && sameCoin(o, pick));
  if (kyc?.status !== "verified") return null; // VerifiedNote explains why
  if (bank === undefined) return <p className="muted">Loading…</p>;
  if (!bank) return <p className="notice warn">Add the bank account buyers should pay before you sell. <Link href="/bank">Add bank account →</Link></p>;

  const post = () => tx.run(async () => {
    const feeBps = BigInt(await clientFor(n).readContract({ address: n.escrow, abi: escrowAbi, functionName: "feeBps" }) as number);
    const total = units! + (units! * feeBps) / 10_000n; // seller's fee (0% during launch) is locked on top
    if (c.address) {
      // Let the escrow take exactly this amount, then lock it.
      await write(account!, n, c.address, erc20Abi, "approve", [n.escrow, total]);
      await write(account!, n, n.escrow, escrowAbi, "createOffer", [c.address, units!, kobo!, minUnits!]);
    } else {
      await write(account!, n, n.escrow, escrowAbi, "createOffer", ["0x0000000000000000000000000000000000000000", units!, kobo!, minUnits!], total);
    }
    setAmount(""); setPrice(""); setMin("");
    refresh();
  }, `Offer posted. Your ${c.symbol} is locked in escrow until it sells or you cancel.`);

  return (
    <div className="layout" style={{ gridTemplateColumns: "minmax(0, 420px) 1fr" }}>
      <form className="card pad" onSubmit={(e) => { e.preventDefault(); post(); }}>
        <h2>Sell {c.symbol} on {n.chain.name}</h2>
        <p className="small muted">Balance: {formatAmount(bal, c.decimals)} {c.symbol}</p>
        <p className="small muted">Buyers pay into: {bank.bank_name} ••••{bank.account_number.slice(-4)} (<Link href="/bank">change</Link>)</p>
        <div className="field"><label htmlFor="s-amt">{c.symbol} to sell</label><input id="s-amt" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="s-price">Price per {c.symbol} (₦)</label><input id="s-price" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} placeholder="1500" /></div>
        <div className="field"><label htmlFor="s-min">Minimum per trade ({c.symbol})</label><input id="s-min" inputMode="decimal" required value={min} onChange={(e) => setMin(e.target.value)} /></div>
        {units && kobo ? <p className="small">If it all sells you receive <strong>{formatKobo(nairaForKobo(units, kobo, c.decimals))}</strong> by bank transfer.</p> : null}
        {(problem || tx.error) && <p className="error" role="alert">{problem || tx.error}</p>}
        {tx.done && <p className="notice">{tx.done}</p>}
        <button className="btn block" disabled={!units || !kobo || !!problem || tx.busy}>{tx.busy ? "Locking…" : `Lock ${c.symbol} and post offer`}</button>
      </form>
      <div>
        <h2>Your {c.symbol} offers</h2>
        <div className="card" style={{ overflowX: "auto" }}>
          {mine.length === 0 ? <p className="muted" style={{ padding: 16 }}>None yet.</p> :
            <table className="table"><thead><tr><th>Left</th><th>Price</th><th></th></tr></thead><tbody>
              {mine.map((o) => <tr key={o.id}>
                <td>{formatAmount(o.remaining, c.decimals)} {c.symbol}</td><td>{formatKobo(o.priceKobo)}</td>
                <td><button className="btn ghost" disabled={tx.busy} onClick={() => tx.run(async () => {
                  await write(account!, n, n.escrow, escrowAbi, "cancelOffer", [BigInt(o.id)]);
                  refresh();
                }, `Offer cancelled. Unsold ${c.symbol} is back in your wallet.`)}>Cancel</button></td>
              </tr>)}
            </tbody></table>}
        </div>
      </div>
    </div>
  );
}
