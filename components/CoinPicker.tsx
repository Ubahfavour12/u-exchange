"use client";
import { NETWORKS, type Coin, type Network } from "@/lib/networks.ts";

export type Pick = { network: Network; coin: Coin };
export const firstPick = (): Pick | null => (NETWORKS[0] ? { network: NETWORKS[0], coin: NETWORKS[0].coins[0] } : null);

/** Network + coin selector. The coin list follows the network, since each network carries different coins. */
export function CoinPicker({ value, onChange, id = "pick" }: { value: Pick; onChange: (p: Pick) => void; id?: string }) {
  return (
    <div className="row">
      <div className="field"><label htmlFor={`${id}-net`}>Network</label>
        <select id={`${id}-net`} value={value.network.chain.id} onChange={(e) => {
          const network = NETWORKS.find((n) => n.chain.id === Number(e.target.value))!;
          onChange({ network, coin: network.coins.find((c) => c.symbol === value.coin.symbol) ?? network.coins[0] });
        }}>
          {NETWORKS.map((n) => <option key={n.chain.id} value={n.chain.id}>{n.chain.name}</option>)}
        </select></div>
      <div className="field"><label htmlFor={`${id}-coin`}>Coin</label>
        <select id={`${id}-coin`} value={value.coin.symbol} onChange={(e) => onChange({ ...value, coin: value.network.coins.find((c) => c.symbol === e.target.value)! })}>
          {value.network.coins.map((c) => <option key={c.symbol} value={c.symbol}>{c.symbol}{c.test ? " (test)" : ""}</option>)}
        </select></div>
    </div>
  );
}

export const NoNetworks = () => <p className="notice warn">No networks are switched on yet. U-Exchange will list them here once the escrow is deployed.</p>;
