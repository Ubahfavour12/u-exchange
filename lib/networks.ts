// The networks and coins U-Exchange trades: the real coin on its own network, never a pegged copy.
// Escrow and token addresses come from contracts/deployments.json (written by contracts/scripts/deploy.js).
import type { Address, Chain } from "viem";
import { base, baseSepolia, bsc, bscTestnet, hardhat, mainnet, polygon, polygonAmoy, sepolia } from "viem/chains";
import deployments from "@/contracts/deployments.json";

export type Coin = { symbol: string; address: Address | null; decimals: number; test?: boolean }; // address null = the network's own coin
export type Network = { chain: Chain; escrow: Address; coins: Coin[] };

const CHAINS: Chain[] = [mainnet, bsc, base, polygon, sepolia, bscTestnet, baseSepolia, polygonAmoy, hardhat];

// Which deployed networks this site shows, e.g. NEXT_PUBLIC_CHAINS=11155111,97 for the test networks.
const enabled = (process.env.NEXT_PUBLIC_CHAINS ?? "").split(",").filter(Boolean).map(Number);

type Deployment = { escrow: string; tokens: { symbol: string; address: string; decimals: number; test?: boolean }[] };

export const NETWORKS: Network[] = Object.entries(deployments as Record<string, Deployment>)
  .filter(([id]) => enabled.includes(Number(id)))
  .flatMap(([id, d]) => {
    const chain = CHAINS.find((c) => c.id === Number(id));
    if (!chain) return [];
    const native: Coin = { symbol: chain.nativeCurrency.symbol, address: null, decimals: chain.nativeCurrency.decimals };
    return [{ chain, escrow: d.escrow as Address, coins: [native, ...d.tokens.map((t) => ({ ...t, address: t.address as Address }))] }];
  });

export const networkById = (id: number) => NETWORKS.find((n) => n.chain.id === id);
export const coinOf = (n: Network, address: Address | null) =>
  n.coins.find((c) => (c.address?.toLowerCase() ?? null) === (address?.toLowerCase() ?? null) || (!c.address && /^0x0+$/.test(address ?? "")));
export const isTestNetwork = (n: Network) => !!n.chain.testnet || n.chain.id === hardhat.id;
