"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getAddress, type Address } from "viem";
import { injected, type Account, clientFor, erc20Abi, escrowAbi } from "@/lib/tx.ts";
import { NETWORKS, type Network } from "@/lib/networks.ts";
import { storedAddress } from "@/lib/wallet.ts";
import { callKyc, type KycStatus } from "@/lib/kyc.ts";

export const STATUSES = ["None", "Open", "Paid", "Disputed", "Released", "Cancelled", "Refunded"] as const;
export type TradeStatus = (typeof STATUSES)[number];
export type Offer = { chainId: number; id: number; seller: Address; token: Address; remaining: bigint; priceKobo: bigint; minTrade: bigint };
export type Trade = {
  chainId: number; id: number; offerId: number; seller: Address; buyer: Address; token: Address;
  amount: bigint; fee: bigint; nairaKobo: bigint; deadline: number; status: TradeStatus;
};
/** chainId -> coin symbol -> balance in smallest units */
export type Balances = Record<number, Record<string, bigint>>;

type Ctx = {
  address: Address | null;
  account: Account | null;
  setWallet: (address: Address | null, account: Account | null) => void;
  connected: number[]; // chain ids answering right now
  now: number; // latest block time (seconds) on any network
  balances: Balances;
  offers: Offer[];
  trades: Trade[];
  refresh: () => void;
  kyc: KycStatus | null;
  refreshKyc: () => void;
};

const C = createContext<Ctx | null>(null);
export const useApp = () => useContext(C)!;

async function readNetwork(n: Network, address: Address | null) {
  const pub = clientFor(n);
  const read = (functionName: string, args: unknown[] = []) => pub.readContract({ address: n.escrow, abi: escrowAbi, functionName, args }) as Promise<any>;
  const [block, nextOffer, nextTrade] = await Promise.all([pub.getBlock(), read("nextOfferId"), read("nextTradeId")]);
  // shortcut: reads every offer and trade each refresh; switch to an event indexer once there are hundreds.
  const [rawOffers, rawTrades] = await Promise.all([
    Promise.all(Array.from({ length: Number(nextOffer) }, (_, i) => read("offers", [BigInt(i)]))),
    Promise.all(Array.from({ length: Number(nextTrade) }, (_, i) => read("trades", [BigInt(i)]))),
  ]);
  const zero = "0x0000000000000000000000000000000000000000";
  const offers: Offer[] = rawOffers.flatMap((o, id) => (o[0] === zero ? [] : [{
    chainId: n.chain.id, id, seller: o[0], token: o[1], remaining: o[2], priceKobo: o[4], minTrade: o[5],
  }]));
  const trades: Trade[] = rawTrades.map((t, id) => ({
    chainId: n.chain.id, id, offerId: Number(t[0]), seller: t[1], buyer: t[2], token: t[3], amount: t[4], fee: t[5],
    nairaKobo: t[6], deadline: Number(t[7]), status: STATUSES[t[8]],
  }));
  const balances: Record<string, bigint> = {};
  if (address) {
    await Promise.all(n.coins.map(async (c) => {
      balances[c.symbol] = c.address
        ? await pub.readContract({ address: c.address, abi: erc20Abi, functionName: "balanceOf", args: [address] })
        : await pub.getBalance({ address });
    }));
  }
  return { offers, trades, balances, time: Number(block.timestamp) };
}

export function Providers({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<Address | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [connected, setConnected] = useState<number[]>([]);
  const [now, setNow] = useState(0);
  const [balances, setBalances] = useState<Balances>({});
  const [offers, setOffers] = useState<Offer[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [tick, setTick] = useState(0);
  const [kyc, setKyc] = useState<KycStatus | null>(null);

  useEffect(() => setAddress(storedAddress() as Address | null), []);
  const setWallet = useCallback((a: Address | null, acc: Account | null) => { setAddress(a); setAccount(acc); }, []);
  // A connected wallet app can switch accounts or disconnect at any time: follow it.
  useEffect(() => {
    const eth = injected();
    if (account?.type !== "json-rpc" || !eth) return;
    const follow = (accs: Address[]) => accs[0] ? setWallet(getAddress(accs[0]), { address: getAddress(accs[0]), type: "json-rpc" }) : setWallet(storedAddress() as Address | null, null);
    eth.on("accountsChanged", follow);
    return () => eth.removeListener("accountsChanged", follow);
  }, [account, setWallet]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const refreshKyc = useCallback(() => {
    if (account) callKyc<KycStatus>(account, "status").then(setKyc, () => setKyc(null));
  }, [account]);
  useEffect(() => { setKyc(null); refreshKyc(); }, [refreshKyc]);

  // Re-read every network every 6 seconds, and right after any change (refresh()).
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const results = await Promise.allSettled(NETWORKS.map((n) => readNetwork(n, address)));
      if (cancelled) return;
      const ok = results.flatMap((r, i) => (r.status === "fulfilled" ? [{ n: NETWORKS[i], ...r.value }] : []));
      setConnected(ok.map((r) => r.n.chain.id));
      setOffers(ok.flatMap((r) => r.offers).sort((a, b) => (a.priceKobo < b.priceKobo ? -1 : 1)));
      setTrades(ok.flatMap((r) => r.trades).sort((a, b) => b.id - a.id));
      setBalances(Object.fromEntries(ok.map((r) => [r.n.chain.id, r.balances])));
      if (ok.length) setNow(Math.max(...ok.map((r) => r.time)));
    };
    load();
    const timer = setInterval(load, 6000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [address, tick]);

  return (
    <C.Provider value={{ address, account, setWallet, connected, now, balances, offers, trades, refresh, kyc, refreshKyc }}>
      {children}
    </C.Provider>
  );
}
