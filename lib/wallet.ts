"use client";
// Built-in wallet: the 12-word phrase is made and kept on this device, encrypted with the user's password
// (PBKDF2 + AES-GCM in the browser's own crypto). U-Exchange never receives it. The same address works on
// Ethereum, BNB Smart Chain, Base and Polygon.
import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import type { LocalAccount } from "viem";

const KEY = "u-exchange-evm-wallet-v1";
export const MIN_PASSWORD = 8;
const ITERATIONS = 310_000;

type Stored = { address: string; salt: string; iv: string; data: string };
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const clean = (phrase: string) => phrase.trim().toLowerCase().split(/\s+/).join(" ");

async function aesKey(password: string, salt: BufferSource) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export const newRecoveryPhrase = () => generateMnemonic(wordlist, 128);
export const isRecoveryPhrase = (words: string) => validateMnemonic(clean(words), wordlist);

/** Encrypts the phrase with `password` and stores it. Returns the unlocked account for this session. */
export async function saveWallet(phrase: string, password: string): Promise<LocalAccount> {
  if (password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters.`);
  const words = clean(phrase);
  if (!validateMnemonic(words, wordlist)) throw new Error("Those 12 words aren't a valid recovery phrase.");
  const account = mnemonicToAccount(words);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(password, salt), new TextEncoder().encode(words)));
  const stored: Stored = { address: account.address, salt: b64(salt), iv: b64(iv), data: b64(data) };
  localStorage.setItem(KEY, JSON.stringify(stored));
  return account;
}

export function storedAddress(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored).address : null;
  } catch {
    return null;
  }
}

/** Throws "Wrong password." if it can't decrypt. */
export async function unlock(password: string): Promise<LocalAccount> {
  const raw = localStorage.getItem(KEY);
  if (!raw) throw new Error("No wallet on this device.");
  const s = JSON.parse(raw) as Stored;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(s.iv) }, await aesKey(password, unb64(s.salt)), unb64(s.data));
    return mnemonicToAccount(new TextDecoder().decode(plain));
  } catch {
    throw new Error("Wrong password.");
  }
}

export const forgetWallet = () => localStorage.removeItem(KEY);

// shortcut: practice-chain faucet signs with Hardhat's public test key #0; it only works on the local chain (31337).
export const localFaucet = () => privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
