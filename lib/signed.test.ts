import test from "node:test";
import assert from "node:assert/strict";
import { Keyring } from "@polkadot/keyring";
import { cryptoWaitReady, signatureVerify } from "@polkadot/util-crypto";
import { u8aToHex, stringToU8a } from "@polkadot/util";
import { ageOn, decodeTrade, isFresh, messageFor, namesMatch, normalisePhone, tradeLimitKobo, tradeStorageKey } from "../supabase/functions/uex-kyc/signed.ts";

test("a wallet signature verifies only for the exact request it signed", async () => {
  await cryptoWaitReady();
  const pair = new Keyring({ type: "sr25519" }).addFromUri("//Test");
  const msg = await messageFor("submit", pair.address, 1000, '{"nin":"12345678901"}');
  const sig = u8aToHex(pair.sign(stringToU8a(msg)));
  assert.ok(signatureVerify(msg, sig, pair.address).isValid);
  // Changing the data, the action or the wallet breaks it.
  assert.ok(!signatureVerify(await messageFor("submit", pair.address, 1000, '{"nin":"99999999999"}'), sig, pair.address).isValid);
  assert.ok(!signatureVerify(await messageFor("staff_review", pair.address, 1000, '{"nin":"12345678901"}'), sig, pair.address).isValid);
  const other = new Keyring({ type: "sr25519" }).addFromUri("//Other");
  assert.ok(!signatureVerify(msg, sig, other.address).isValid);
});

test("requests expire after 5 minutes either way", () => {
  assert.ok(isFresh(1_000_000, 1_000_000 + 299_000));
  assert.ok(!isFresh(1_000_000, 1_000_000 + 301_000));
  assert.ok(!isFresh(1_000_000 + 301_000, 1_000_000));
  assert.ok(!isFresh(NaN, 0));
});

test("Nigerian phone numbers", () => {
  assert.equal(normalisePhone("0803 123 4567"), "+2348031234567");
  assert.equal(normalisePhone("+234 803-123-4567"), "+2348031234567");
  assert.equal(normalisePhone("2349031234567"), "+2349031234567");
  assert.equal(normalisePhone("0603 123 4567"), null);
  assert.equal(normalisePhone("080312345"), null);
});

test("age from date of birth", () => {
  const today = new Date(Date.UTC(2026, 10, 28));
  assert.equal(ageOn("2008-11-28", today), 18);
  assert.equal(ageOn("2008-11-29", today), 17);
  assert.ok(Number.isNaN(ageOn("2000-02-31", today)));
  assert.ok(Number.isNaN(ageOn("28/11/2000", today)));
});

test("trade limits: ₦200k for 5 days, then ₦5m, staff override wins, unverified 0", () => {
  const t0 = Date.parse("2026-11-01T00:00:00Z"), day = 86_400_000;
  assert.equal(tradeLimitKobo(null, t0), 0);
  assert.equal(tradeLimitKobo("2026-11-01T00:00:00Z", t0 + 4 * day), 20_000_000);
  assert.equal(tradeLimitKobo("2026-11-01T00:00:00Z", t0 + 5 * day), 500_000_000);
  assert.equal(tradeLimitKobo("2026-11-01T00:00:00Z", t0, 2_000_000_000), 2_000_000_000);
});

test("bank account name must match the verified name", () => {
  assert.ok(namesMatch("Adaeze Test Okafor", "OKAFOR ADAEZE TEST"));
  assert.ok(namesMatch("Okafor, Adaeze-Test", "adaeze test okafor"));
  assert.ok(!namesMatch("Adaeze Okafor", "Adaeze Test Okafor"));
  assert.ok(!namesMatch("", ""));
});
