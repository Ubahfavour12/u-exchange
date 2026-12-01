// Deploys the escrow (and, on test networks, test USDT/USDC/cNGN) and records addresses in deployments.json.
//   RPC_URL=... DEPLOYER_KEY=0x... ADMIN=0x... ARBITERS=0xA,0xB,0xC node scripts/deploy.js
// With no env vars it deploys to a local `npx hardhat node` using its built-in test accounts.
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const RPC_URL = process.env.RPC_URL ?? "http://127.0.0.1:8545";
// Hardhat's public test key #0; only ever used for the local practice chain.
const KEY = process.env.DEPLOYER_KEY ?? "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const art = (n) => JSON.parse(readFileSync(`artifacts/${n}.json`, "utf8"));

const pub = createPublicClient({ transport: http(RPC_URL) });
const chainId = await pub.getChainId();
const local = chainId === 31337;
const account = privateKeyToAccount(KEY);
const wallet = createWalletClient({ account, transport: http(RPC_URL), chain: { id: chainId, name: String(chainId), nativeCurrency: { name: "", symbol: "", decimals: 18 }, rpcUrls: { default: { http: [RPC_URL] } } } });
const accounts = local ? await pub.request({ method: "eth_accounts" }) : [];
const admin = process.env.ADMIN ?? account.address;
const arbiters = process.env.ARBITERS?.split(",") ?? accounts.slice(1, 4);
if (arbiters.length < 3) throw new Error("Set ARBITERS to at least 3 comma-separated addresses.");

async function deploy(name, args) {
  const c = art(name);
  const hash = await wallet.deployContract({ abi: c.abi, bytecode: c.bytecode, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`${name} ${args.slice(0, 1).join("")}: ${r.contractAddress}`);
  return r.contractAddress;
}
async function send(address, abi, functionName, args) {
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address, abi, functionName, args }) });
}

const escrow = await deploy("UExchangeEscrow", [admin, arbiters]);
const tokens = [];
if (process.env.MAINNET !== "1") {
  // Test networks only: our own test coins that anyone can mint, standing in for USDT, USDC and cNGN.
  for (const [symbol, decimals] of [["USDT", 6], ["USDC", 6], ["cNGN", 6]]) {
    const address = await deploy("MockToken", [symbol, decimals]);
    if (admin === account.address) await send(escrow, art("UExchangeEscrow").abi, "setToken", [address, true]);
    tokens.push({ symbol, address, decimals, test: true });
  }
}
const file = "deployments.json";
let all = {};
try { all = JSON.parse(readFileSync(file, "utf8")); } catch {}
all[chainId] = { escrow, tokens, deployedAt: new Date().toISOString() };
writeFileSync(file, JSON.stringify(all, null, 2) + "\n");
console.log(`saved to ${file} under chain ${chainId}`);
