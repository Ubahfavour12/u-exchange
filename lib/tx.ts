"use client";
import { BaseError, ContractFunctionRevertedError, createPublicClient, createWalletClient, erc20Abi, http, type Abi, type Address, type LocalAccount, type PublicClient } from "viem";
import abi from "@/lib/abi.json";
import type { Network } from "@/lib/networks.ts";

export const escrowAbi = abi.escrow as Abi;
export const mintAbi = abi.testToken as Abi;
export { erc20Abi };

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
    if (/insufficient funds/i.test(e.message)) return "Not enough coins to pay the network fee.";
    return e.shortMessage;
  }
  return (e as Error).message || "Something went wrong.";
}

/** Checks the call first (so problems show before paying a fee), sends it, and waits until it's in a block. */
export async function write(account: LocalAccount, n: Network, address: Address, abiOf: Abi, functionName: string, args: unknown[] = [], value?: bigint) {
  const pub = clientFor(n);
  try {
    const { request } = await pub.simulateContract({ account, address, abi: abiOf, functionName, args, value });
    const hash = await createWalletClient({ account, chain: n.chain, transport: http() }).writeContract(request);
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("The transaction failed on the network.");
    return r;
  } catch (e) {
    throw new Error(friendly(e));
  }
}

/** Sends the network's own coin (ETH, BNB...). */
export async function sendNative(account: LocalAccount, n: Network, to: Address, value: bigint) {
  try {
    const hash = await createWalletClient({ account, chain: n.chain, transport: http() }).sendTransaction({ to, value });
    return await clientFor(n).waitForTransactionReceipt({ hash });
  } catch (e) {
    throw new Error(friendly(e));
  }
}
