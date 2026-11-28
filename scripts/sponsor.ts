// Sends the 0.01 UCN fee credit to newly verified users. Runs on the uchain server once a minute (systemd timer).
// The sponsor wallet's phrase stays on that server; Supabase only knows its address (SPONSOR_ADDRESS secret).
//   node --experimental-strip-types scripts/sponsor.ts            send pending credits
//   node --experimental-strip-types scripts/sponsor.ts address    print the sponsor address
import { readFileSync } from "node:fs";
import { ApiPromise, WsProvider } from "@polkadot/api";
import { Keyring } from "@polkadot/keyring";
import { stringToU8a, u8aToHex } from "@polkadot/util";
import { cryptoWaitReady } from "@polkadot/util-crypto";
import { signedBody } from "../supabase/functions/uex-kyc/signed.ts";

const KYC_URL = process.env.KYC_URL ?? "https://bymmnznfkloyngjrmnzs.supabase.co/functions/v1/uex-kyc";
const UCHAIN_WS = process.env.UCHAIN_WS ?? "ws://127.0.0.1:9944";
const SEED_FILE = process.env.SPONSOR_SEED_FILE ?? "/etc/uchain/sponsor-seed";
const TOPUP = 10_000_000_000n; // 0.01 UCN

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

const { wallets } = await call<{ wallets: string[] }>("sponsor_claim");
if (wallets.length) {
  const api = await ApiPromise.create({ provider: new WsProvider(UCHAIN_WS), noInitWarn: true });
  for (const wallet of wallets) {
    try {
      const tx: string = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("not included within 60s")), 60_000);
        api.tx.balances.transferKeepAlive(wallet, TOPUP).signAndSend(sponsor, ({ status, dispatchError }) => {
          if (dispatchError) { clearTimeout(timer); reject(new Error(dispatchError.isModule ? api.registry.findMetaError(dispatchError.asModule).name : dispatchError.toString())); }
          else if (status.isInBlock) { clearTimeout(timer); resolve(status.asInBlock.toHex()); }
        }).catch(reject);
      });
      await call("sponsor_done", { wallet, ok: true, tx });
      console.log(`sent 0.01 UCN to ${wallet} in ${tx}`);
    } catch (e) {
      await call("sponsor_done", { wallet, ok: false, error: (e as Error).message });
      console.error(`failed for ${wallet}: ${(e as Error).message}`);
    }
  }
  await api.disconnect();
}
