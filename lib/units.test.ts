import test from "node:test";
import assert from "node:assert/strict";
import { formatAmount, formatKobo, nairaForKobo, parseAmount, parseNairaToKobo } from "./units.ts";

test("amounts for 6- and 18-decimal coins", () => {
  assert.equal(parseAmount("1.5", 6), 1_500_000n);
  assert.equal(parseAmount("1,000", 18), 1000n * 10n ** 18n);
  assert.equal(parseAmount("0.000001", 6), 1n);
  assert.equal(parseAmount("0.0000001", 6), null); // more decimals than the coin has
  for (const bad of ["", "-1", "1e5", "abc", "1.2.3"]) assert.equal(parseAmount(bad, 18), null, bad);
  assert.equal(formatAmount(1_500_000n, 6), "1.5");
  assert.equal(formatAmount(1234n * 10n ** 18n + 567_891_000_000_000_000n, 18, 4), "1,234.5678");
  assert.equal(formatAmount(0n, 18), "0");
});

test("naira parsing and the escrow's naira rule", () => {
  assert.equal(parseNairaToKobo("₦1,500.5"), 150050n);
  assert.equal(parseNairaToKobo("1.234"), null);
  assert.equal(formatKobo(300_000n), "₦3,000.00");
  // Matches the contract test: 100 USDT (18 decimals) at ₦1,500 = ₦150,000.00
  assert.equal(nairaForKobo(100n * 10n ** 18n, 150_000n, 18), 15_000_000n);
  // 250.5 cNGN (6 decimals) at ₦1 = ₦250.50
  assert.equal(nairaForKobo(250_500_000n, 100n, 6), 25_050n);
});
