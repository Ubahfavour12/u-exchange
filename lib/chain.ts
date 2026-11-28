"use client";
import { ApiPromise, WsProvider } from "@polkadot/api";
import type { SubmittableExtrinsic } from "@polkadot/api/types";
import type { KeyringPair } from "@polkadot/keyring/types";

/** The uchain node this site talks to. */
export const UCHAIN_WS = process.env.NEXT_PUBLIC_UCHAIN_WS ?? "ws://127.0.0.1:9944";

let api: Promise<ApiPromise> | null = null;
export const getApi = () => (api ??= ApiPromise.create({ provider: new WsProvider(UCHAIN_WS), noInitWarn: true }));

type Events = import("@polkadot/types/interfaces").EventRecord[];

/** Sign, send and wait until the transaction is in a block. Rejects with the chain's own error text. */
export async function submit(tx: SubmittableExtrinsic<"promise">, signer: KeyringPair): Promise<Events> {
  const a = await getApi();
  return new Promise((resolve, reject) => {
    let unsub: (() => void) | undefined;
    tx.signAndSend(signer, ({ status, dispatchError, events }) => {
      if (dispatchError) {
        unsub?.();
        if (dispatchError.isModule) {
          const e = a.registry.findMetaError(dispatchError.asModule);
          reject(new Error(friendly(e.name) ?? `${e.section}.${e.name}`));
        } else reject(new Error(dispatchError.toString()));
      } else if (status.isInBlock) {
        unsub?.();
        resolve(events);
      }
    }).then((u) => { unsub = u; }, reject);
  });
}

// Plain-English versions of the chain's error names.
const MESSAGES: Record<string, string> = {
  InsufficientBalance: "Not enough UCN.",
  FundsUnavailable: "Not enough available UCN (some may be locked in escrow).",
  ExistentialDeposit: "Amount too small: an account must keep at least 0.001 UCN.",
  Expendability: "This would empty your account. Keep a little UCN for fees.",
  OwnOffer: "You can't buy from your own offer.",
  AmountTooSmall: "Amount is below the offer's minimum.",
  AmountTooLarge: "Amount is more than the offer has left.",
  BadNairaAmount: "Amount is too small to price in naira.",
  MinTradeTooSmall: "Minimum trade must be at least 0.001 UCN.",
  PaymentWindowClosed: "The payment window has closed.",
  PaymentWindowOpen: "Only the buyer can cancel until the payment window closes.",
  WrongStatus: "This trade can't do that right now.",
  NotSeller: "Only the seller can do this.",
  NotBuyer: "Only the buyer can do this.",
  NotParty: "Only the buyer or seller can do this.",
};
const friendly = (name: string) => MESSAGES[name];
