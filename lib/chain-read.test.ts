// Checks the server function's light trade reader against a real chain. Needs `uchain-node --dev --tmp` on :9944;
// skipped otherwise.
import test from "node:test";
import assert from "node:assert/strict";
import { ApiPromise, WsProvider } from "@polkadot/api";
import { Keyring } from "@polkadot/keyring";
import { blake2AsU8a, encodeAddress } from "@polkadot/util-crypto";
import { decodeTrade, tradeStorageKey } from "../supabase/functions/uex-kyc/signed.ts";

const up = await fetch("http://127.0.0.1:9944", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"id":1,"jsonrpc":"2.0","method":"system_health"}' }).then(() => true, () => false);

test("decodeTrade reads an escrow trade exactly as the chain stores it", { skip: !up && "no local uchain node" }, async () => {
  const api = await ApiPromise.create({ provider: new WsProvider("ws://127.0.0.1:9944"), noInitWarn: true });
  const k = new Keyring({ type: "sr25519" });
  const seller = k.addFromUri("//Alice//stash"), buyer = k.addFromUri("//Bob//stash");
  const send = (tx: any, who: any) => new Promise<void>((ok, no) => tx.signAndSend(who, ({ status, dispatchError }: any) =>
    dispatchError ? no(new Error(dispatchError.toString())) : status.isInBlock && ok()).catch(no));
  const UNIT = 10n ** 12n;
  await send(api.tx.p2pEscrow.createOffer(5n * UNIT, 150_000, UNIT), seller);
  const offerId = (await api.query.p2pEscrow.nextOfferId() as any).toNumber() - 1;
  await send(api.tx.p2pEscrow.openTrade(offerId, 2n * UNIT), buyer);
  const tradeId = (await api.query.p2pEscrow.nextTradeId() as any).toNumber() - 1;
  await send(api.tx.p2pEscrow.markPaid(tradeId), buyer);

  // Same key as the full library builds.
  assert.equal(tradeStorageKey(tradeId, (d) => blake2AsU8a(d, 128)), api.query.p2pEscrow.trades.key(tradeId));
  const res = await fetch("http://127.0.0.1:9944", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "state_getStorage", params: [tradeStorageKey(tradeId, (d) => blake2AsU8a(d, 128))] }) }).then((r) => r.json());
  const t = decodeTrade(res.result, (pub) => encodeAddress(pub, 42));
  assert.deepEqual(t, { seller: seller.address, buyer: buyer.address, nairaKobo: 300_000, status: "Paid" });
  await api.disconnect();
});
