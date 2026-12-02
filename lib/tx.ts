"use client";
import { BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, custom, getAddress, erc20Abi, http, type Abi, type Address, type EIP1193Provider, type JsonRpcAccount, type LocalAccount, type PublicClient } from "viem";
import abi from "@/lib/abi.json";
import type { Network } from "@/lib/networks.ts";

export const escrowAbi = abi.escrow as Abi;
export const mintAbi = abi.testToken as Abi;
export { erc20Abi };

/** The built-in wallet (key on this device) or a connected one (MetaMask, Trust Wallet, Binance Web3: key stays in that app). */
export type Account = LocalAccount | JsonRpcAccount;

/** The wallet app injected into this browser, if any. */
export const injected = () => (typeof window === "undefined" ? undefined : (window as { ethereum?: EIP1193Provider }).ethereum);

/** Asks the wallet app to connect; returns the address the user picked. */
export async function connectInjected(): Promise<Account> {
  const eth = injected();
  if (!eth) throw new Error("No wallet app found. Open this site inside your wallet app's browser, or install MetaMask.");
  const [address] = await eth.request({ method: "eth_requestAccounts" });
  if (!address) throw new Error("The wallet didn't share an address.");
  return { address: getAddress(address), type: "json-rpc" }; // wallet apps may send lowercase; the contract compares checksummed
}

/** A client that can sign on network n. A connected wallet is asked to switch to n first (and add it if it doesn't know it). */
async function walletFor(account: Account, n: Network) {
  if (account.type === "local") return createWalletClient({ account, chain: n.chain, transport: http() });
  const w = createWalletClient({ account, chain: n.chain, transport: custom(injected()!) });
  if ((await w.getChainId()) !== n.chain.id) {
    try { await w.switchChain({ id: n.chain.id }); }
    catch (e) { if ((e as { code?: number }).code === 4902 || /unrecognized|not added/i.test(String(e))) await w.addChain({ chain: n.chain }); else throw e; }
  }
  return w;
}

export async function signMessage(account: Account, message: string): Promise<string> {
  if (account.type === "local") return account.signMessage({ message });
  return createWalletClient({ account, transport: custom(injected()!) }).signMessage({ message });
}

const clients = new Map<number, PublicClient>();
export function clientFor(n: Network): PublicClient {
  if (!clients.has(n.chain.id)) clients.set(n.chain.id, createPublicClient({ chain: n.chain, transport: http() }) as PublicClient);
  return clients.get(n.chain.id)!;
}

// Plain-English versions of the escrow contract's errors.
const MESSAGES: Record<string, string> = {
  NotAllowed: "This coin isn't supported.",
  BadAmount: "That amount isn't allowed for this offer.",
  BadPayment: "The payment amount didn't match.",
  NotFound: "That offer no longer exists.",
  NotSeller: "Only the seller can do this.",
  NotBuyer: "Only the buyer can do this.",
  NotParty: "Only the buyer or seller can do this.",
  NotArbiter: "Only an arbiter can do this.",
  OwnOffer: "You can't buy from your own offer.",
  WrongStatus: "This trade can't do that right now.",
  WindowClosed: "The payment window has closed.",
  WindowOpen: "Only the buyer can cancel until the payment window closes.",
  BadNaira: "Amount is too small to price in naira.",
};

export function friendly(e: unknown): string {
  if (e instanceof BaseError) {
    const reverted = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = reverted?.data?.errorName;
    if (name) return MESSAGES[name] ?? name;
    if (/rejected|denied/i.test(e.message)) return "You cancelled it in your wallet.";
    if (/insufficient funds/i.test(e.message)) return "Not enough coins to pay the network fee.";
    return e.shortMessage;
  }
  return (e as Error).message || "Something went wrong.";
}

/** Checks the call first (so problems show before paying a fee), sends it, and waits until it's in a block. */
export async function write(account: Account, n: Network, address: Address, abiOf: Abi, functionName: string, args: unknown[] = [], value?: bigint) {
  const pub = clientFor(n);
  try {
    const { request } = await pub.simulateContract({ account, address, abi: abiOf, functionName, args, value });
    const hash = await (await walletFor(account, n)).writeContract(request);
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("The transaction failed on the network.");
    return r;
  } catch (e) {
    throw new Error(friendly(e));
  }
}

/** Sends the network's own coin (ETH, BNB...). */
export async function sendNative(account: Account, n: Network, to: Address, value: bigint) {
  try {
    const hash = await (await walletFor(account, n)).sendTransaction({ account, chain: n.chain, to, value });
    return await clientFor(n).waitForTransactionReceipt({ hash });
  } catch (e) {
    throw new Error(friendly(e));
  }
}
