"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { Status } from "@/components/bits.tsx";
import { useTx } from "@/components/useTx.ts";
import { getApi, submit } from "@/lib/chain.ts";
import { formatKobo, formatUcn } from "@/lib/units.ts";

const SECONDS_PER_BLOCK = 6;

export default function TradePage() {
  return <WalletGate><TradeView /></WalletGate>;
}

function TradeView() {
  const { id } = useParams<{ id: string }>();
  const { trades, address, pair, block } = useApp();
  const tx = useTx();
  const t = trades.find((x) => x.id === Number(id));
  if (!t) return <div className="wrap section"><h1>Trade #{id}</h1><p className="muted">Loading from uchain… If this doesn't appear, the trade doesn't exist.</p><Link href="/">Back to dashboard</Link></div>;

  const role = t.buyer === address ? "buyer" : t.seller === address ? "seller" : null;
  const left = Math.max(0, (t.deadline - block) * SECONDS_PER_BLOCK);
  const expired = block > t.deadline;
  const act = (name: "markPaid" | "release" | "cancelTrade" | "dispute", ok: string, ask?: string) => () => {
    if (ask && !confirm(ask)) return;
    tx.run(async () => { await submit((await getApi()).tx.p2pEscrow[name](t.id), pair!); }, ok);
  };

  return (
    <div className="wrap section" style={{ maxWidth: 720 }}>
      <p className="small"><Link href="/">← Dashboard</Link></p>
      <h1>Trade #{t.id} <Status s={t.status} /></h1>
      {!role && <p className="notice warn">You're not part of this trade.</p>}

      <div className="card pad" style={{ marginBottom: 16 }}>
        <table className="costs"><tbody>
          <tr><td>UCN</td><td>{formatUcn(t.amount)} UCN</td></tr>
          <tr><td>Naira to pay</td><td><strong>{formatKobo(t.nairaKobo)}</strong></td></tr>
          <tr><td>You are</td><td>{role ?? "viewer"}</td></tr>
          {t.status === "Open" && <tr><td>Time left to pay</td><td>{expired ? "Expired" : `${Math.floor(left / 60)} min ${left % 60}s`}</td></tr>}
        </tbody></table>
      </div>

      {role && t.status === "Open" && role === "buyer" && <div className="card pad" style={{ marginBottom: 16 }}>
        <h2>1. Pay the seller</h2>
        <p>Send exactly <strong>{formatKobo(t.nairaKobo)}</strong> from a bank account in your own name.</p>
        {/* shortcut: seller bank details need the U-Exchange database (paid Supabase); until then the parties exchange them off-app. */}
        <p className="notice warn">Seller bank details will show here once the U-Exchange database is connected. Never pay a different account name from the seller's verified name.</p>
        <h2 style={{ marginTop: 16 }}>2. Tell the seller you've paid</h2>
        <div className="row">
          <button className="btn" disabled={tx.busy || expired} onClick={act("markPaid", "Marked as paid. The seller will now check their bank and release your UCN.", "Only confirm after the money has left your account. Marking paid without paying can get your account banned. Continue?")}>I've paid</button>
          <button className="btn ghost" disabled={tx.busy} onClick={act("cancelTrade", "Trade cancelled.", "Cancel this trade? Don't cancel if you already sent money.")}>Cancel trade</button>
        </div>
      </div>}

      {role === "seller" && (t.status === "Open" || t.status === "Paid") && <div className="card pad" style={{ marginBottom: 16 }}>
        <h2>{t.status === "Paid" ? "The buyer says they've paid" : "Waiting for the buyer's payment"}</h2>
        <p>Check your <strong>bank app</strong> for <strong>{formatKobo(t.nairaKobo)}</strong>. Don't trust screenshots or SMS alerts: they can be faked.</p>
        <div className="row">
          <button className="btn" disabled={tx.busy} onClick={act("release", "UCN released to the buyer. Trade complete.", `Release ${formatUcn(t.amount)} UCN to the buyer? Only do this after ${formatKobo(t.nairaKobo)} is in your bank account. This can't be undone.`)}>I received the money: release UCN</button>
          {t.status === "Open" && expired && <button className="btn ghost" disabled={tx.busy} onClick={act("cancelTrade", "Trade cancelled. Your UCN is back on offer.")}>Cancel (buyer didn't pay)</button>}
        </div>
      </div>}

      {role && t.status === "Paid" && <div className="card pad" style={{ marginBottom: 16 }}>
        <h2>Problem?</h2>
        <p className="small">If the money hasn't arrived or the seller won't release, open a dispute. U-Exchange will review the evidence and decide who gets the UCN.</p>
        <button className="btn danger" disabled={tx.busy} onClick={act("dispute", "Dispute opened. U-Exchange support will contact you.", "Open a dispute for this trade?")}>Open dispute</button>
      </div>}

      {t.status === "Disputed" && <p className="notice warn">This trade is in dispute. U-Exchange support is reviewing it, and the UCN stays locked until they decide.</p>}
      {t.status === "Released" && <p className="notice">Complete: {formatUcn(t.amount)} UCN went to the buyer.</p>}
      {(t.status === "Cancelled" || t.status === "Refunded") && <p className="notice">This trade was {t.status.toLowerCase()}. The UCN went back to the seller.</p>}

      {tx.done && <p className="notice" role="status">{tx.done}</p>}
      {tx.error && <p className="error" role="alert">{tx.error}</p>}
    </div>
  );
}
