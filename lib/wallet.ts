"use client";
// Non-custodial wallet: the key is made and kept in this browser, encrypted with the user's password.
// U-Exchange never receives it. Losing both the password and the 12 words means losing the coins.
import { Keyring } from "@polkadot/keyring";
import type { KeyringPair, KeyringPair$Json } from "@polkadot/keyring/types";
import { cryptoWaitReady, mnemonicGenerate, mnemonicValidate } from "@polkadot/util-crypto";

const KEY = "u-exchange-wallet-v1";
export const MIN_PASSWORD = 8;

async function keyring() {
  await cryptoWaitReady();
  return new Keyring({ type: "sr25519", ss58Format: 42 });
}

export const newRecoveryPhrase = () => mnemonicGenerate(12);
export const isRecoveryPhrase = (words: string) => mnemonicValidate(words.trim().toLowerCase().split(/\s+/).join(" "));

/** Encrypts the key with `password` and stores it. Returns the unlocked pair for this session. */
export async function saveWallet(phrase: string, password: string): Promise<KeyringPair> {
  if (password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`);
  const words = phrase.trim().toLowerCase().split(/\s+/).join(" ");
  if (!mnemonicValidate(words)) throw new Error("Those 12 words aren't a valid recovery phrase.");
  const pair = (await keyring()).addFromMnemonic(words);
  localStorage.setItem(KEY, JSON.stringify(pair.toJson(password)));
  return pair;
}

export function storedAddress(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as KeyringPair$Json).address : null;
  } catch {
    return null;
  }
}

/** Throws "Wrong password." if it can't decrypt. */
export async function unlock(password: string): Promise<KeyringPair> {
  const raw = localStorage.getItem(KEY);
  if (!raw) throw new Error("No wallet on this device.");
  const pair = (await keyring()).addFromJson(JSON.parse(raw));
  try {
    pair.decodePkcs8(password);
  } catch {
    throw new Error("Wrong password.");
  }
  return pair;
}

export const forgetWallet = () => localStorage.removeItem(KEY);

// shortcut: dev-chain faucet signs with the well-known //Alice test key; only works on a Development chain, remove before mainnet.
export async function devFaucetPair(): Promise<KeyringPair> {
  return (await keyring()).addFromUri("//Alice");
}
