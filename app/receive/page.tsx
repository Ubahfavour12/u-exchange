"use client";
import { useApp } from "@/components/Providers.tsx";
import { WalletGate } from "@/components/WalletGate.tsx";
import { CopyAddress } from "@/components/bits.tsx";

export default function ReceivePage() {
  return <WalletGate><Receive /></WalletGate>;
}

function Receive() {
  const { address } = useApp();
  return (
    <div className="wrap section" style={{ maxWidth: 560 }}>
      <h1>Receive UCN</h1>
      <div className="card pad">
        <p>Share this address to receive UCN on uchain. Only send UCN here: other coins will be lost.</p>
        <CopyAddress address={address!} />
      </div>
    </div>
  );
}
