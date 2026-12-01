"use client";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { CopyAddress } from "@/components/bits.tsx";
import { NETWORKS } from "@/lib/networks.ts";

export default function ReceivePage() {
  return <WalletGate><Receive /></WalletGate>;
}

function Receive() {
  const { address } = useApp();
  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      <h1>Receive crypto</h1>
      <div className="card pad">
        <p>Share this address to receive crypto. It works on: <strong>{NETWORKS.map((n) => n.chain.name).join(", ") || "no networks yet"}</strong>.</p>
        <p className="notice warn small">Only receive coins U-Exchange supports ({[...new Set(NETWORKS.flatMap((n) => n.coins.map((c) => c.symbol)))].join(", ")}), on those networks. Bitcoin and TRON use different addresses and aren't supported yet: anything sent from those networks to this address will be lost.</p>
        <CopyAddress address={address!} />
      </div>
    </div>
  );
}
