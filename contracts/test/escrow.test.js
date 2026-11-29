// Escrow tests on Hardhat's local practice chain. Run: npm test (from contracts/).
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createPublicClient, createTestClient, createWalletClient, http, parseUnits, parseEther, zeroAddress } from "viem";
import { hardhat } from "viem/chains";

const PORT = 8547, url = `http://127.0.0.1:${PORT}`;
const art = (n) => JSON.parse(readFileSync(`artifacts/${n}.json`, "utf8"));
const Escrow = art("UExchangeEscrow"), Token = art("MockToken"), FOT = art("FeeOnTransferToken");
let node, pub, testc, A; // A = named accounts
let admin, seller, buyer, other, arb1, arb2, arb3, arb4;

before(async () => {
  node = spawn("npx", ["hardhat", "node", "--port", String(PORT)], { stdio: "ignore" });
  pub = createPublicClient({ chain: hardhat, transport: http(url) });
  for (let i = 0; i < 100; i++) { try { await pub.getBlockNumber(); break; } catch { await new Promise((r) => setTimeout(r, 300)); } }
  testc = createTestClient({ chain: hardhat, mode: "hardhat", transport: http(url) });
  [admin, seller, buyer, other, arb1, arb2, arb3, arb4] = await pub.request({ method: "eth_accounts" });
});
after(() => node.kill());

const wallet = (account) => createWalletClient({ account, chain: hardhat, transport: http(url) });
async function deploy(c, args = [], from = admin) {
  const hash = await wallet(from).deployContract({ abi: c.abi, bytecode: c.bytecode, args });
  return (await pub.waitForTransactionReceipt({ hash })).contractAddress;
}
/** Simulates first (so reverts surface with the contract's error name), then sends and waits. */
async function call(address, abi, fn, args, from, value) {
  const { request } = await pub.simulateContract({ address, abi, functionName: fn, args, account: from, value });
  const hash = await wallet(from).writeContract(request);
  const r = await pub.waitForTransactionReceipt({ hash });
  assert.equal(r.status, "success");
  return r;
}
const read = (address, abi, fn, args = []) => pub.readContract({ address, abi, functionName: fn, args });
const bal = (token, who) => read(token, Token.abi, "balanceOf", [who]);
const later = async (s) => { await testc.increaseTime({ seconds: s }); await testc.mine({ blocks: 1 }); };

async function setup({ decimals = 18 } = {}) {
  const esc = await deploy(Escrow, [admin, [arb1, arb2, arb3]]);
  const usdt = await deploy(Token, ["USDT", decimals]);
  await call(esc, Escrow.abi, "setToken", [usdt, true], admin);
  await call(usdt, Token.abi, "mint", [seller, parseUnits("10000", decimals)], admin);
  await call(usdt, Token.abi, "approve", [esc, 2n ** 255n], seller);
  const E = (fn, args, from, value) => call(esc, Escrow.abi, fn, args, from, value);
  return { esc, usdt, E, R: (fn, args) => read(esc, Escrow.abi, fn, args) };
}
const nextIds = async (R) => [Number(await R("nextOfferId")) - 1, Number(await R("nextTradeId")) - 1];

test("USDT happy path: lock, trade, pay, release", async () => {
  const { esc, usdt, E, R } = await setup();
  await E("createOffer", [usdt, parseUnits("1000", 18), 150_000n, parseUnits("10", 18)], seller); // ₦1,500 per USDT
  assert.equal(await bal(usdt, esc), parseUnits("1000", 18));
  await E("openTrade", [0n, parseUnits("100", 18)], buyer);
  const t = await R("trades", [0n]);
  assert.equal(t[6], 15_000_000n); // ₦150,000.00 in kobo
  await E("markPaid", [0n], buyer);
  await assert.rejects(E("release", [0n], buyer), /NotSeller/);
  await E("release", [0n], seller);
  assert.equal(await bal(usdt, buyer), parseUnits("100", 18));
  assert.equal(await bal(usdt, esc), parseUnits("900", 18));
  await assert.rejects(E("release", [0n], seller), /WrongStatus/);
});

test("6-decimal naira stablecoin prices correctly", async () => {
  const { usdt: cngn, E, R } = await setup({ decimals: 6 });
  await E("createOffer", [cngn, parseUnits("1000", 6), 100n, parseUnits("1", 6)], seller); // 1 cNGN = ₦1
  await E("openTrade", [0n, parseUnits("250.5", 6)], buyer);
  assert.equal((await R("trades", [0n]))[6], 25_050n); // ₦250.50
});

test("BNB offers use the exact amount sent", async () => {
  const { esc, E } = await setup();
  await assert.rejects(E("createOffer", [zeroAddress, parseEther("1"), 1_000_000_00n, parseEther("0.1")], seller, parseEther("0.5")), /BadPayment/);
  await E("createOffer", [zeroAddress, parseEther("1"), 1_000_000_00n, parseEther("0.1")], seller, parseEther("1"));
  const before = await pub.getBalance({ address: buyer });
  await E("openTrade", [0n, parseEther("0.4")], buyer);
  await E("release", [0n], seller);
  const after = await pub.getBalance({ address: buyer });
  assert.ok(after - before > parseEther("0.39")); // 0.4 BNB minus the buyer's gas
  assert.equal(await pub.getBalance({ address: esc }), parseEther("0.6"));
});

test("only approved coins; fee-on-transfer tokens refused", async () => {
  const { esc, E } = await setup();
  const fake = await deploy(Token, ["USDT", 18]); // a scam "USDT" not on the list
  await call(fake, Token.abi, "mint", [seller, 100n], admin);
  await assert.rejects(E("createOffer", [fake, 100n, 1n, 1n], seller), /NotAllowed/);
  const fot = await deploy(FOT);
  await call(esc, Escrow.abi, "setToken", [fot, true], admin);
  await call(fot, FOT.abi, "mint", [seller, parseUnits("100", 18)], admin);
  await call(fot, FOT.abi, "approve", [esc, 2n ** 255n], seller);
  await assert.rejects(E("createOffer", [fot, parseUnits("100", 18), 1n, 1n], seller), /BadPayment/);
  await assert.rejects(call(esc, Escrow.abi, "setToken", [fake, true], other), /NotAdmin/);
});

test("trade size rules", async () => {
  const { usdt, E, R } = await setup();
  await E("createOffer", [usdt, parseUnits("105", 18), 150_000n, parseUnits("10", 18)], seller);
  await assert.rejects(E("openTrade", [0n, parseUnits("1", 18)], seller), /OwnOffer/);
  await assert.rejects(E("openTrade", [0n, parseUnits("106", 18)], buyer), /BadAmount/);
  await assert.rejects(E("openTrade", [0n, parseUnits("9", 18)], buyer), /BadAmount/);
  await E("openTrade", [0n, parseUnits("100", 18)], buyer);
  await E("openTrade", [0n, parseUnits("5", 18)], other); // last 5 is below the minimum but allowed
  assert.equal((await R("offers", [0n]))[0], zeroAddress); // fully taken offer is removed
});

test("30-minute payment window and cancelling", async () => {
  const { esc, usdt, E, R } = await setup();
  await E("createOffer", [usdt, parseUnits("100", 18), 150_000n, parseUnits("10", 18)], seller);
  await E("openTrade", [0n, parseUnits("40", 18)], buyer);
  await assert.rejects(E("cancelTrade", [0n], seller), /WindowOpen/);
  await E("cancelTrade", [0n], buyer); // buyer can always back out
  assert.equal((await R("offers", [0n]))[2], parseUnits("100", 18)); // coins back on sale
  await E("openTrade", [0n, parseUnits("100", 18)], buyer); // takes everything, offer removed
  await later(31 * 60);
  await assert.rejects(E("markPaid", [1n], buyer), /WindowClosed/);
  await E("cancelTrade", [1n], seller);
  assert.equal(await bal(usdt, seller), parseUnits("10000", 18)); // all back with the seller
  assert.equal(await bal(usdt, esc), 0n);
});

test("disputes: 2 of 3 arbiters decide, either way", async () => {
  const { esc, usdt, E, R } = await setup();
  await E("createOffer", [usdt, parseUnits("200", 18), 150_000n, parseUnits("10", 18)], seller);
  await E("openTrade", [0n, parseUnits("100", 18)], buyer);
  await E("openTrade", [0n, parseUnits("100", 18)], other);
  await assert.rejects(E("dispute", [0n], buyer), /WrongStatus/); // must be marked paid first
  await E("markPaid", [0n], buyer); await E("markPaid", [1n], other);
  await assert.rejects(E("dispute", [0n], other), /NotParty/);
  await E("dispute", [0n], buyer); await E("dispute", [1n], seller);
  await assert.rejects(E("voteDispute", [0n, true], buyer), /NotArbiter/);
  await assert.rejects(E("cancelTrade", [0n], buyer), /WrongStatus/);

  await E("voteDispute", [0n, true], arb1);
  assert.equal((await R("trades", [0n]))[8], 3); // still Disputed after one vote
  await E("voteDispute", [0n, true], arb2);
  assert.equal((await R("trades", [0n]))[8], 4); // Released
  assert.equal(await bal(usdt, buyer), parseUnits("100", 18));

  await E("voteDispute", [1n, true], arb1); // split vote...
  await E("voteDispute", [1n, false], arb2);
  assert.equal((await R("trades", [1n]))[8], 3);
  await E("voteDispute", [1n, false], arb3); // ...third arbiter decides for the seller
  assert.equal((await R("trades", [1n]))[8], 6); // Refunded
  assert.equal(await bal(usdt, other), 0n);
  assert.equal(await bal(usdt, esc), 0n);
});

test("a removed arbiter's vote stops counting; 5 arbiters need 3", async () => {
  const { usdt, E, R } = await setup();
  await E("createOffer", [usdt, parseUnits("100", 18), 150_000n, parseUnits("10", 18)], seller);
  await E("openTrade", [0n, parseUnits("100", 18)], buyer);
  await E("markPaid", [0n], buyer); await E("dispute", [0n], buyer);
  await E("voteDispute", [0n, true], arb1);
  await E("setArbiters", [[arb2, arb3, arb4, other, admin]], admin); // arb1 removed, now 5
  assert.equal(await R("threshold"), 3n);
  await assert.rejects(E("voteDispute", [0n, true], arb1), /NotArbiter/);
  await E("voteDispute", [0n, true], arb2);
  await E("voteDispute", [0n, true], arb3);
  assert.equal((await R("trades", [0n]))[8], 3); // arb1's old vote doesn't count: only 2 of 5
  await E("voteDispute", [0n, true], arb4);
  assert.equal((await R("trades", [0n]))[8], 4);
  await assert.rejects(E("setArbiters", [[arb1, arb1, arb2]], admin), /BadArbiters/);
  await assert.rejects(E("setArbiters", [[arb1, arb2]], admin), /BadArbiters/);
});

test("fees: 0% now; later up to 0.5%, paid by the seller only", async () => {
  const { esc, usdt, E } = await setup();
  await assert.rejects(E("setFee", [51, admin], admin), /FeeTooHigh/);
  await assert.rejects(E("setFee", [50, other], other), /NotAdmin/);
  const recipient = arb4;
  await E("setFee", [50, recipient], admin); // 0.5%
  await E("createOffer", [usdt, parseUnits("1000", 18), 150_000n, parseUnits("10", 18)], seller);
  assert.equal(await bal(usdt, esc), parseUnits("1005", 18)); // seller locks the fee on top
  await E("openTrade", [0n, parseUnits("100", 18)], buyer);
  await E("release", [0n], seller);
  assert.equal(await bal(usdt, buyer), parseUnits("100", 18)); // buyer gets the full amount
  assert.equal(await bal(usdt, recipient), parseUnits("0.5", 18));
  await E("cancelOffer", [0n], seller); // unsold 900 + its 4.5 fee come back
  assert.equal(await bal(usdt, seller), parseUnits("10000", 18) - parseUnits("100.5", 18));
  assert.equal(await bal(usdt, esc), 0n);
});
