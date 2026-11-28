"use client";
import { useState } from "react";

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="row" style={{ alignItems: "center", gap: 8 }}>
      <span className="mono" style={{ flex: "1 1 240px" }}>{address}</span>
      <button className="btn ghost" style={{ flex: "0 0 auto" }} onClick={async () => {
        try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
      }}>{copied ? "Copied ✓" : "Copy"}</button>
    </div>
  );
}

export const Status = ({ s }: { s: string }) => <span className={`pill ${s}`}>{s}</span>;
