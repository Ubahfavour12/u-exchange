// U-Exchange sponsor. Runs on the uchain server once a minute (systemd timer). It sends:
//  1. the first 0.01 UCN fee credit to newly verified users;
//  2. a refill back up to 0.01 UCN after a completed trade of ₦5,000+ (at most once a day per wallet).
// The sponsor wallet's phrase stays on that server; Supabase only knows its address (SPONSOR_ADDRESS secret).
//   node --experimental-strip-types scripts/sponsor.ts            run once
//   node --experimental-strip-types scripts/sponsor.ts address    print the sponsor address
import { readFileSync, writeFileSync } from "node:fs";
import { ApiPromise, WsProvider } from "@polkadot/api";
import { Keyring } from "@polkadot/keyring";
import { stringToU8a, u8aToHex } from "@polkadot/util";
import { cryptoWaitReady } from "@polkadot/util-crypto";
import { MIN_REFILL_TRADE_KOBO, signedBody } from "../supabase/functions/uex-kyc/signed.ts";

const KYC_URL = process.env.KYC_URL ?? "https://bymmnznfkloyngjrmnzs.supabase.co/functions/v1/uex-kyc";
const UCHAIN_WS = process.env.UCHAIN_WS ?? "ws://127.0.0.1:9944";
const SEED_FILE = process.env.SPONSOR_SEED_FILE ?? "/etc/uchain/sponsor-seed";
const STATE_FILE = process.env.SPONSOR_STATE_FILE ?? "/var/lib/uchain/sponsor-last-block"; // last block scanned for refills
const CREDIT = 10_000_000_000n; // 0.01 UCN
const MAX_BLOCKS_PER_RUN = 600; // catch up at most an hour of blocks per run

await cryptoWaitReady();
const sponsor = new Keyring({ type: "sr25519", ss58Format: 42 }).addFromMnemonic(readFileSync(SEED_FILE, "utf8").trim());
if (process.argv[2] === "address") {
  console.log(sponsor.address);
  process.exit(0);
}

async function call<T>(action: string, data: unknown = {}): Promise<T> {
  const res = await fetch(KYC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: await signedBody(sponsor.address, action, data, (m) => u8aToHex(sponsor.sign(stringToU8a(m)))),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${action}: ${body.error}`);
  return body as T;
}

const api = await ApiPromise.create({ provider: new WsProvider(UCHAIN_WS), noInitWarn: true });

function pay(wallet: string, amount: bigint): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("not included within 60s")), 60_000);
    api.tx.balances.transferKeepAlive(wallet, amount).signAndSend(sponsor, ({ status, dispatchError }) => {
      if (dispatchError) { clearTimeout(timer); reject(new Error(dispatchError.isModule ? api.registry.findMetaError(dispatchError.asModule).name : dispatchError.toString())); }
      else if (status.isInBlock) { clearTimeout(timer); resolve(status.asInBlock.toHex()); }
    }).catch(reject);
  });
}

// 1. First fee credits.
const { wallets } = await call<{ wallets: string[] }>("sponsor_claim");
for (const wallet of wallets) {
  try {
    const tx = await pay(wallet, CREDIT);
    await call("sponsor_done", { wallet, ok: true, tx });
    console.log(`fee credit: 0.01 UCN to ${wallet} in ${tx}`);
  } catch (e) {
    await call("sponsor_done", { wallet, ok: false, error: (e as Error).message });
    console.error(`fee credit failed for ${wallet}: ${(e as Error).message}`);
  }
}

// 2. Refills after completed trades of ₦5,000 or more.
async function refill(wallet: string) {
  const free = (await api.query.system.account(wallet) as any).data.free.toBigInt() as bigint;
  if (free >= CREDIT) return; // still has its fee credit
  const { ok } = await call<{ ok: boolean }>("refill_claim", { wallet }); // verified and not refilled in the last day
  if (!ok) return;
  try {
    console.log(`refill: ${wallet} back to 0.01 UCN in ${await pay(wallet, CREDIT - free)}`);
  } catch (e) {
    console.error(`refill failed for ${wallet}: ${(e as Error).message}`); // today's refill is used up; tomorrow it can retry
  }
}

const head = (await api.rpc.chain.getHeader()).number.toNumber();
let last: number;
try { last = Number(readFileSync(STATE_FILE, "utf8")); } catch { last = head - 1; } // first run: start from now
const to = Math.min(head, last + MAX_BLOCKS_PER_RUN);
for (let n = last + 1; n <= to; n++) {
  const events = await (await api.at(await api.rpc.chain.getBlockHash(n))).query.system.events() as any;
  for (const { event } of events) {
    const done = api.events.p2pEscrow.Released.is(event) ||
      (api.events.p2pEscrow.DisputeResolved.is(event) && (event.data as any).toBuyer.isTrue);
    if (!done) continue;
    const trade = (await api.query.p2pEscrow.trades((event.data as any).tradeId) as any).unwrap();
    if (trade.nairaKobo.toBigInt() < BigInt(MIN_REFILL_TRADE_KOBO)) continue;
    for (const wallet of [trade.seller.toString(), trade.buyer.toString()]) await refill(wallet);
  }
}
if (to > last) writeFileSync(STATE_FILE, String(to));
await api.disconnect();
