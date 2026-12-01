// Coin amounts are BigInt in the coin's smallest unit (USDT has 6 decimals, ETH and BNB 18); naira is in kobo.

/** "1.5" with 6 decimals -> 1_500_000n. Null for anything that isn't a plain positive amount. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const s = text.trim().replace(/,/g, "");
  const m = s.match(/^(\d+)(?:\.(\d+))?$/);
  if (!m || (m[2]?.length ?? 0) > decimals) return null;
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt((m[2] ?? "").padEnd(decimals, "0") || "0");
}

/** 1_500_000n with 6 decimals -> "1.5" (up to `maxDp` decimals, rounded down). */
export function formatAmount(units: bigint, decimals: number, maxDp = 6): string {
  const base = 10n ** BigInt(decimals);
  const frac = (units % base).toString().padStart(decimals, "0").slice(0, maxDp).replace(/0+$/, "");
  return (units / base).toLocaleString("en-NG") + (frac ? "." + frac : "");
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

/** Same rule as the escrow contract's nairaFor: naira owed, rounded down. */
export const nairaForKobo = (amount: bigint, priceKobo: bigint, decimals: number) => (amount * priceKobo) / 10n ** BigInt(decimals);
