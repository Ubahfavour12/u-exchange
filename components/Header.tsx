"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useApp } from "./Providers.tsx";
import { NETWORKS, isTestNetwork } from "@/lib/networks.ts";

const LINKS = [["/", "Dashboard"], ["/p2p", "P2P"], ["/send", "Send"], ["/receive", "Receive"], ["/verify", "Verify"], ["/bank", "Bank"]] as const;

export function Header() {
  const path = usePathname();
  const { connected } = useApp();
  const test = NETWORKS.some(isTestNetwork);
  return (
    <>
      {test && <div className="testnet">Test networks: coins here have no real value.</div>}
      <header className="header">
        <div className="wrap">
          <Link href="/" className="logo" aria-label="U-Exchange home">U-<span>Exchange</span></Link>
          <nav className="nav" aria-label="Main">
            {LINKS.map(([href, label]) => (
              <Link key={href} href={href} aria-current={path === href || (href !== "/" && path.startsWith(href)) ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
          <span className="status" aria-live="polite">
            <span className={`dot ${connected.length ? "on" : ""}`} aria-hidden="true" />
            {!NETWORKS.length ? "No networks yet" : connected.length ? `${connected.length} of ${NETWORKS.length} networks online` : "Connecting…"}
          </span>
        </div>
      </header>
    </>
  );
}
