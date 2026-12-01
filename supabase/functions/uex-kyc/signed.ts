// Shared by the website and the uex-kyc server function: every request is signed by the user's wallet key,
// so the server knows which wallet is asking without passwords or sessions.

/** A signed request older (or further in the future) than this is refused. */
export const MAX_AGE_MS = 5 * 60_000;

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The exact text the wallet signs. `payloadJson` is sent as-is, so both sides hash the same bytes. */
export async function messageFor(action: string, wallet: string, ts: number, payloadJson: string): Promise<string> {
  return `U-Exchange request\naction: ${action}\nwallet: ${wallet}\ntime: ${ts}\ndata: ${await sha256Hex(payloadJson)}`;
}

export const isFresh = (ts: number, now: number) => Number.isFinite(ts) && Math.abs(now - ts) <= MAX_AGE_MS;

/** Nigerian phone in any common form -> +234XXXXXXXXXX, or null. */
export function normalisePhone(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, "");
  const m = d.match(/^(?:\+?234|0)([789][01]\d{8})$/);
  return m ? "+234" + m[1] : null;
}

/** Whole years between an ISO date of birth and `today`. NaN if the date is invalid. */
export function ageOn(dob: string, today: Date): number {
  const m = dob.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NaN;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const birth = new Date(Date.UTC(y, mo - 1, d));
  if (birth.getUTCMonth() !== mo - 1 || birth.getUTCDate() !== d) return NaN; // e.g. 2000-02-31
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < mo || (today.getUTCMonth() + 1 === mo && today.getUTCDate() < d)) age--;
  return age;
}

/** The JSON body for a request to uex-kyc, signed with `sign` (the wallet's signer, returning hex). */
export async function signedBody(wallet: string, action: string, data: unknown, sign: (message: string) => string | Promise<string>) {
  const ts = Date.now();
  const payload = JSON.stringify(data);
  return JSON.stringify({ action, wallet, ts, payload, signature: await sign(await messageFor(action, wallet, ts, payload)) });
}

// ---- Trade limits (naira, in kobo) ----
const DAY_MS = 86_400_000;
export const LIMIT_NEW_KOBO = 20_000_000; // ₦200,000 per trade for the first 5 days after verification
export const LIMIT_KOBO = 500_000_000; // ₦5,000,000 after that
export const MIN_REFILL_TRADE_KOBO = 500_000; // a completed trade of ₦5,000+ earns a fee-credit top-up (once a day)

/** Per-trade naira limit in kobo. 0 = not verified. Staff can raise it with `override` after a clean history. */
export function tradeLimitKobo(verifiedAt: string | null | undefined, now: number, override?: number | null): number {
  if (!verifiedAt) return 0;
  if (override) return override;
  return now - Date.parse(verifiedAt) < 5 * DAY_MS ? LIMIT_NEW_KOBO : LIMIT_KOBO;
}

/** Bank account name must be the verified name: same words, any order, any case, punctuation ignored. */
const words = (s: string) => s.toUpperCase().replace(/[^A-Z\s]/g, " ").split(/\s+/).filter(Boolean).sort().join(" ");
export const namesMatch = (a: string, b: string) => words(a) !== "" && words(a) === words(b);

// ---- Reading an escrow trade straight from uchain storage (no heavy chain library needed) ----
// twox128("P2pEscrow") ++ twox128("Trades"); the trade id follows as blake2_128(id) ++ id (Blake2_128Concat).
export const TRADES_PREFIX = "0x040062cd4626e59f55606edcbdb6742dc377256b7711faa8ab176cba3381ce03";
export const TRADE_STATUSES = ["Open", "Paid", "Disputed", "Released", "Cancelled", "Refunded"] as const;
const hex = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, "0")).join("");
const u64le = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; };

export const tradeStorageKey = (id: number, blake2_128: (data: Uint8Array) => Uint8Array) =>
  TRADES_PREFIX + hex(blake2_128(u64le(id))) + hex(u64le(id));

export type ChainTrade = { seller: string; buyer: string; nairaKobo: number; status: (typeof TRADE_STATUSES)[number] };

/** Decodes the SCALE bytes of pallet_p2p_escrow::Trade. `address` turns a 32-byte account into an ss58 address. */
export function decodeTrade(storageHex: string, address: (pub: Uint8Array) => string): ChainTrade {
  const b = Uint8Array.from(storageHex.replace(/^0x/, "").match(/../g)!.map((x) => parseInt(x, 16)));
  if (b.length !== 109) throw new Error(`unexpected trade size ${b.length}`); // 8 + 32 + 32 + 16 + 16 + 1 + 4
  const v = new DataView(b.buffer);
  const u128 = (o: number) => v.getBigUint64(o, true) + (v.getBigUint64(o + 8, true) << 64n);
  return {
    seller: address(b.slice(8, 40)),
    buyer: address(b.slice(40, 72)),
    nairaKobo: Number(u128(88)),
    status: TRADE_STATUSES[b[104]],
  };
}
