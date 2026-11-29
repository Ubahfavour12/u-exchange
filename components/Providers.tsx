"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { KeyringPair } from "@polkadot/keyring/types";
import { getApi } from "@/lib/chain.ts";
import { storedAddress } from "@/lib/wallet.ts";
import { callKyc, type KycStatus } from "@/lib/kyc.ts";

export type Offer = { id: number; seller: string; remaining: bigint; priceKobo: bigint; minTrade: bigint };
export type TradeStatus = "Open" | "Paid" | "Disputed" | "Released" | "Cancelled" | "Refunded";
export type Trade = {
  id: number; offerId: number; seller: string; buyer: string; amount: bigint;
  nairaKobo: bigint; status: TradeStatus; deadline: number;
};

type Ctx = {
  address: string | null;
  pair: KeyringPair | null;
  setWallet: (address: string | null, pair: KeyringPair | null) => void;
  connected: boolean;
  chainName: string;
  isDev: boolean;
  block: number;
  free: bigint;
  held: bigint;
  offers: Offer[];
  trades: Trade[];
  /** Identity check for the unlocked wallet; null until loaded or if it couldn't be loaded. */
  kyc: KycStatus | null;
  refreshKyc: () => void;
};

const C = createContext<Ctx | null>(null);
export const useApp = () => useContext(C)!;

const big = (v: { toString(): string }) => BigInt(v.toString());

export function Providers({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [pair, setPair] = useState<KeyringPair | null>(null);
  const [connected, setConnected] = useState(false);
  const [chainName, setChainName] = useState("");
  const [block, setBlock] = useState(0);
  const [free, setFree] = useState(0n);
  const [held, setHeld] = useState(0n);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [kyc, setKyc] = useState<KycStatus | null>(null);
  const refreshKyc = useCallback(() => {
    if (pair) callKyc<KycStatus>(pair, "status").then(setKyc, () => setKyc(null));
  }, [pair]);
  useEffect(() => { setKyc(null); refreshKyc(); }, [refreshKyc]);

  useEffect(() => setAddress(storedAddress()), []);

  const setWallet = useCallback((a: string | null, p: KeyringPair | null) => { setAddress(a); setPair(p); }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    (async () => {
      const api = await getApi();
      if (cancelled) return;
      setConnected(true);
      setChainName((await api.rpc.system.chain()).toString());
      api.on("disconnected", () => setConnected(false));
      api.on("connected", () => setConnected(true));
      stop = await api.rpc.chain.subscribeNewHeads(async (h) => {
        setBlock(h.number.toNumber());
        // shortcut: scans every offer and trade each block; add an indexer once there are thousands.
        const [offerEntries, tradeEntries] = await Promise.all([
          api.query.p2pEscrow.offers.entries(),
          api.query.p2pEscrow.trades.entries(),
        ]);
        setOffers(offerEntries.flatMap(([k, v]) => {
          if ((v as any).isNone) return [];
          const o = (v as any).unwrap();
          return [{ id: Number(k.args[0].toString()), seller: o.seller.toString(), remaining: big(o.remaining), priceKobo: big(o.priceKobo), minTrade: big(o.minTrade) }];
        }).sort((a, b) => (a.priceKobo < b.priceKobo ? -1 : 1)));
        setTrades(tradeEntries.flatMap(([k, v]) => {
          if ((v as any).isNone) return [];
          const t = (v as any).unwrap();
          return [{ id: Number(k.args[0].toString()), offerId: Number(t.offerId.toString()), seller: t.seller.toString(), buyer: t.buyer.toString(), amount: big(t.amount), nairaKobo: big(t.nairaKobo), status: t.status.type as TradeStatus, deadline: Number(t.deadline.toString()) }];
        }).sort((a, b) => b.id - a.id));
      });
    })().catch(() => setConnected(false));
    return () => { cancelled = true; stop?.(); };
  }, []);

  // Balance follows the wallet address.
  useEffect(() => {
    if (!address) { setFree(0n); setHeld(0n); return; }
    let stop: (() => void) | undefined;
    getApi().then(async (api) => {
      // Untyped chain: the subscribe form returns an unsubscribe function.
      stop = (await api.query.system.account(address, (acc: any) => {
        setFree(big(acc.data.free));
        setHeld(big(acc.data.reserved)); // escrow holds show up as reserved
      })) as unknown as () => void;
    }).catch(() => {});
    return () => stop?.();
  }, [address]);

  return (
    <C.Provider value={{ address, pair, setWallet, connected, chainName, isDev: /development/i.test(chainName), block, free, held, offers, trades, kyc, refreshKyc }}>
      {children}
    </C.Provider>
  );
}
