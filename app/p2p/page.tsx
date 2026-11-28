"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useApp, type Offer } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { short } from "@/components/bits.tsx";
import { useTx } from "@/components/useTx.ts";
import { getApi, submit } from "@/lib/chain.ts";
import { FEE_RESERVE, UNIT, formatKobo, formatUcn, nairaForKobo, parseNairaToKobo, parseUcn, spendable } from "@/lib/units.ts";

export default function P2pPage() {
  return <WalletGate><Suspense><P2p /></Suspense></WalletGate>;
}

function P2p() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = sp.get("tab") === "sell" ? "sell" : "buy";
  return (
    <div className="wrap section">
      <h1>P2P: trade UCN for naira</h1>
      <p className="muted">The seller's UCN is locked in escrow on uchain. You pay naira by bank transfer, and the seller releases the coins. If something goes wrong, open a dispute.</p>
      <div className="row" role="tablist" style={{ margin: "16px 0", gap: 8 }}>
        {(["buy", "sell"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`btn ${tab === t ? "" : "ghost"}`} style={{ flex: "0 0 auto" }}
            onClick={() => router.replace(t === "sell" ? "/p2p?tab=sell" : "/p2p")}>{t === "buy" ? "Buy UCN" : "Sell UCN"}</button>
        ))}
      </div>
      {tab === "buy" ? <Buy /> : <Sell />}
    </div>
  );
}

function Buy() {
  const { offers, address } = useApp();
  const [open, setOpen] = useState<number | null>(null);
  const list = offers.filter((o) => o.seller !== address);
  return (
    <div className="card" style={{ overflowX: "auto" }}>
      {list.length === 0 ? <p className="muted" style={{ padding: 16 }}>No offers yet. Check back soon, or post one under "Sell UCN".</p> :
        <table className="table"><thead><tr><th>Seller</th><th>Price per UCN</th><th>Available</th><th>Min per trade</th><th></th></tr></thead><tbody>
          {list.map((o) => [
            <tr key={o.id}>
              <td className="mono">{short(o.seller)}</td>
              <td><strong>{formatKobo(o.priceKobo)}</strong></td>
              <td>{formatUcn(o.remaining)} UCN</td>
              <td>{formatUcn(o.minTrade)} UCN</td>
              <td><button className="btn" onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? "Close" : "Buy"}</button></td>
            </tr>,
            open === o.id && <tr key={`f${o.id}`}><td colSpan={5}><BuyForm offer={o} /></td></tr>,
          ])}
        </tbody></table>}
    </div>
  );
}

function BuyForm({ offer }: { offer: Offer }) {
  const { pair } = useApp();
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const tx = useTx();
  const units = parseUcn(amount);
  const naira = units ? nairaForKobo(units, offer.priceKobo) : 0n;
  const problem = !amount ? "" : !units ? "Enter an amount like 10 or 2.5." :
    units > offer.remaining ? "More than this offer has." :
    units < offer.minTrade && units !== offer.remaining ? `Minimum is ${formatUcn(offer.minTrade)} UCN.` :
    naira === 0n ? "Too small to price in naira." : "";
  return (
    <form className="row" style={{ alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); tx.run(async () => {
      const api = await getApi();
      const events = await submit(api.tx.p2pEscrow.openTrade(offer.id, units!), pair!);
      const opened = events.find((r) => api.events.p2pEscrow.TradeOpened.is(r.event));
      if (opened) router.push(`/trades/${(opened.event.data as any).tradeId.toString()}`);
    }); }}>
      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`amt${offer.id}`}>UCN to buy</label>
        <input id={`amt${offer.id}`} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      <div style={{ flex: "1 1 200px" }}>You'll pay <strong>{formatKobo(naira)}</strong> by bank transfer within 30 minutes.</div>
      <button className="btn" style={{ flex: "0 0 auto" }} disabled={!units || !!problem || tx.busy}>{tx.busy ? "Opening…" : "Start trade"}</button>
      {(problem || tx.error) && <p className="error" role="alert" style={{ flexBasis: "100%" }}>{problem || tx.error}</p>}
    </form>
  );
}

function Sell() {
  const { pair, free, offers, address } = useApp();
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const [min, setMin] = useState("1");
  const tx = useTx();
  const units = parseUcn(amount);
  const kobo = parseNairaToKobo(price);
  const minUnits = parseUcn(min);
  const problem = !amount || !price ? "" : !units ? "Enter an amount like 100." : units > spendable(free) ? `More than you can sell: ${formatUcn(FEE_RESERVE)} UCN is kept for network fees.` :
    !kobo ? "Enter a price like 1500." : !minUnits || minUnits < UNIT / 1000n ? "Minimum trade must be at least 0.001 UCN." :
    minUnits > units ? "Minimum trade can't be more than the amount." : "";
  const mine = offers.filter((o) => o.seller === address);

  return (
    <div className="layout" style={{ gridTemplateColumns: "minmax(0, 420px) 1fr" }}>
      <form className="card pad" onSubmit={(e) => { e.preventDefault(); tx.run(async () => {
        const api = await getApi();
        await submit(api.tx.p2pEscrow.createOffer(units!, kobo!, minUnits!), pair!);
        setAmount(""); setPrice("");
      }, "Offer posted. Your UCN is locked in escrow until it sells or you cancel."); }}>
        <h2>Post a sell offer</h2>
        <p className="small muted">You can sell: {formatUcn(spendable(free))} UCN ({formatUcn(FEE_RESERVE)} UCN kept for network fees)</p>
        <div className="field"><label htmlFor="s-amt">UCN to sell</label><input id="s-amt" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label htmlFor="s-price">Price per UCN (₦)</label><input id="s-price" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} placeholder="1500" /></div>
        <div className="field"><label htmlFor="s-min">Minimum per trade (UCN)</label><input id="s-min" inputMode="decimal" required value={min} onChange={(e) => setMin(e.target.value)} /></div>
        {units && kobo ? <p className="small">If it all sells you receive <strong>{formatKobo(nairaForKobo(units, kobo))}</strong> by bank transfer.</p> : null}
        {(problem || tx.error) && <p className="error" role="alert">{problem || tx.error}</p>}
        {tx.done && <p className="notice">{tx.done}</p>}
        <button className="btn block" disabled={!units || !kobo || !!problem || tx.busy}>{tx.busy ? "Posting…" : "Lock UCN and post offer"}</button>
      </form>
      <div>
        <h2>Your offers</h2>
        <div className="card" style={{ overflowX: "auto" }}>
          {mine.length === 0 ? <p className="muted" style={{ padding: 16 }}>None yet.</p> :
            <table className="table"><thead><tr><th>Left</th><th>Price</th><th></th></tr></thead><tbody>
              {mine.map((o) => <tr key={o.id}>
                <td>{formatUcn(o.remaining)} UCN</td><td>{formatKobo(o.priceKobo)}</td>
                <td><button className="btn ghost" disabled={tx.busy} onClick={() => tx.run(async () => {
                  await submit((await getApi()).tx.p2pEscrow.cancelOffer(o.id), pair!);
                }, "Offer cancelled. Unsold UCN is back in your wallet.")}>Cancel</button></td>
              </tr>)}
            </tbody></table>}
        </div>
      </div>
    </div>
  );
}
