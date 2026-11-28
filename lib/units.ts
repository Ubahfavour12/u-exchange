// UCN has 12 decimals on uchain; naira prices are kept in kobo. All amounts are BigInt so nothing rounds silently.
export const DECIMALS = 12;
export const UNIT = 10n ** BigInt(DECIMALS);

/** "1.5" -> 1_500_000_000_000n. Returns null for anything that isn't a plain positive amount. */
export function parseUcn(text: string): bigint | null {
  const s = text.trim().replace(/,/g, "");
  const m = s.match(/^(\d+)(?:\.(\d+))?$/);
  if (!m || (m[2]?.length ?? 0) > DECIMALS) return null;
  return BigInt(m[1]) * UNIT + BigInt((m[2] ?? "").padEnd(DECIMALS, "0") || "0");
}

/** 1_500_000_000_000n -> "1.5" (up to `maxDp` decimals, rounded down). */
export function formatUcn(units: bigint, maxDp = 4): string {
  const whole = units / UNIT;
  const frac = (units % UNIT).toString().padStart(DECIMALS, "0").slice(0, maxDp).replace(/0+$/, "");
  return whole.toLocaleString("en-NG") + (frac ? "." + frac : "");
}

/** "1,500.50" naira -> 150050n kobo. */
export function parseNairaToKobo(text: string): bigint | null {
  const s = text.trim().replace(/[₦,\s]/g, "");
  const m = s.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  return BigInt(m[1]) * 100n + BigInt((m[2] ?? "").padEnd(2, "0"));
}

export const formatKobo = (kobo: bigint) =>
  "₦" + (kobo / 100n).toLocaleString("en-NG") + "." + (kobo % 100n).toString().padStart(2, "0");

/** Kept back from Send/Sell so the wallet can always pay network fees (also the size of the KYC fee top-up). */
export const FEE_RESERVE = UNIT / 100n; // 0.01 UCN
export const spendable = (free: bigint) => (free > FEE_RESERVE ? free - FEE_RESERVE : 0n);

/** Same rule as the chain's escrow: naira owed, rounded down. Keep in step with pallet `naira_for`. */
export const nairaForKobo = (amount: bigint, priceKobo: bigint) => (amount * priceKobo) / UNIT;
