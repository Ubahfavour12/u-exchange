import test from "node:test";
import assert from "node:assert/strict";
import { UNIT, formatKobo, formatUcn, nairaForKobo, parseNairaToKobo, parseUcn, spendable } from "./units.ts";

test("UCN parsing and formatting", () => {
  assert.equal(parseUcn("1.5"), 1_500_000_000_000n);
  assert.equal(parseUcn("1,000"), 1000n * UNIT);
  assert.equal(parseUcn("0.000000000001"), 1n);
  assert.equal(parseUcn("0.0000000000001"), null); // more than 12 decimals
  for (const bad of ["", "-1", "1e5", "abc", "1.2.3"]) assert.equal(parseUcn(bad), null, bad);
  assert.equal(formatUcn(1_500_000_000_000n), "1.5");
  assert.equal(formatUcn(1234n * UNIT + 567_891_000_000n), "1,234.5678");
  assert.equal(formatUcn(0n), "0");
});

test("0.01 UCN is always kept back for fees", () => {
  assert.equal(spendable(5n * UNIT), 5n * UNIT - UNIT / 100n);
  assert.equal(spendable(UNIT / 100n), 0n);
  assert.equal(spendable(0n), 0n);
});

test("naira parsing and the escrow's naira rule", () => {
  assert.equal(parseNairaToKobo("₦1,500.5"), 150050n);
  assert.equal(parseNairaToKobo("1500"), 150000n);
  assert.equal(parseNairaToKobo("1.234"), null);
  assert.equal(formatKobo(300_000n), "₦3,000.00");
  // 2 UCN at ₦1,500 = ₦3,000 (matches pallet test happy_path_moves_ucn_to_buyer)
  assert.equal(nairaForKobo(2n * UNIT, 150_000n), 300_000n);
  assert.equal(nairaForKobo(1n, 999n), 0n);
});
