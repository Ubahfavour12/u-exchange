const { ApiPromise, WsProvider } = require('@polkadot/api');
// Needs a fresh `uchain-node --dev --tmp` on ws://127.0.0.1:9944. Checks no sudo, arbiter majority, technical committee two-thirds.
const { Keyring } = require('@polkadot/keyring');
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok -', m); };
const UNIT = 10n ** 12n;
(async () => {
  const api = await ApiPromise.create({ provider: new WsProvider('ws://127.0.0.1:9944'), noInitWarn: true });
  const k = new Keyring({ type: 'sr25519' });
  const [alice, bob, seller, buyer, dave] = ['//Alice', '//Bob', '//Alice//stash', '//Bob//stash', '//Dave'].map((u) => k.addFromUri(u));
  // Wait for inclusion; return events, throw on dispatch error.
  const send = (tx, who) => new Promise((res, rej) => tx.signAndSend(who, ({ status, events, dispatchError }) => {
    if (dispatchError) return rej(new Error(dispatchError.isModule ? api.registry.findMetaError(dispatchError.asModule).name : dispatchError.toString()));
    if (status.isInBlock) res(events);
  }).catch(rej));
  const executed = (events) => events.map((e) => e.event).find((e) => e.method === 'Executed' || e.method === 'Dispatched');
  const resultOk = (e) => e.data.result.isOk;

  ok(api.tx.sudo === undefined, 'admin key (sudo) is gone from uchain');
  ok((await api.query.arbiters.members()).length === 3 && (await api.query.technicalCommittee.members()).length === 3, 'arbiters and technical committee each have 3 members');

  // A disputed trade.
  await send(api.tx.p2pEscrow.createOffer(10n * UNIT, 150000, UNIT), seller);
  const offerId = (await api.query.p2pEscrow.nextOfferId()).toNumber() - 1;
  await send(api.tx.p2pEscrow.openTrade(offerId, 2n * UNIT), buyer);
  const tradeId = (await api.query.p2pEscrow.nextTradeId()).toNumber() - 1;
  await send(api.tx.p2pEscrow.markPaid(tradeId), buyer);
  await send(api.tx.p2pEscrow.dispute(tradeId), buyer);
  ok((await api.query.p2pEscrow.trades(tradeId)).unwrap().status.type === 'Disputed', 'trade is in dispute');

  const resolve = api.tx.p2pEscrow.resolveDispute(tradeId, true);
  await send(resolve, alice).then(() => ok(false, 'direct resolve should fail'), (e) => ok(e.message === 'BadOrigin', 'one arbiter calling directly is refused'));
  // A "motion" with threshold 1 runs immediately with just 1 of 3 votes: must not pass the majority check.
  let ev = await send(api.tx.arbiters.propose(1, resolve, resolve.encodedLength), alice);
  ok(!resultOk(executed(ev)), 'one arbiter alone (1 of 3) cannot settle the dispute');

  const buyerBefore = (await api.query.system.account(buyer.address)).data.free.toBigInt();
  ev = await send(api.tx.arbiters.propose(2, resolve, resolve.encodedLength), alice);
  const proposed = ev.map((e) => e.event).find((e) => e.method === 'Proposed');
  const [ , index, hash ] = proposed.data;
  await send(api.tx.arbiters.vote(hash, index, true), alice);
  await send(api.tx.arbiters.vote(hash, index, true), bob);
  ev = await send(api.tx.arbiters.close(hash, index, { refTime: 5_000_000_000, proofSize: 100_000 }, resolve.encodedLength), alice);
  ok(resultOk(executed(ev)), 'two of three arbiters voting together settle it');
  ok((await api.query.p2pEscrow.trades(tradeId)).unwrap().status.type === 'Released', 'trade released to buyer');
  ok((await api.query.system.account(buyer.address)).data.free.toBigInt() - buyerBefore === 2n * UNIT, 'buyer received exactly 2 UCN');

  // Root authority now needs two-thirds of the technical committee.
  const rootCall = api.tx.committeeRoot.dispatchAsRoot(api.tx.balances.forceSetBalance(dave.address, 5n * UNIT));
  ev = await send(api.tx.technicalCommittee.propose(1, rootCall, rootCall.encodedLength), alice);
  ok(!resultOk(executed(ev)), 'one committee member alone cannot act as root');
  ok((await api.query.system.account(dave.address)).data.free.toBigInt() === 0n, 'so nothing changed');
  ev = await send(api.tx.technicalCommittee.propose(2, rootCall, rootCall.encodedLength), alice);
  const p2 = ev.map((e) => e.event).find((e) => e.method === 'Proposed');
  await send(api.tx.technicalCommittee.vote(p2.data[2], p2.data[1], true), alice);
  await send(api.tx.technicalCommittee.vote(p2.data[2], p2.data[1], true), bob);
  ev = await send(api.tx.technicalCommittee.close(p2.data[2], p2.data[1], { refTime: 5_000_000_000, proofSize: 100_000 }, rootCall.encodedLength), alice);
  const disp = ev.map((e) => e.event).find((e) => e.method === 'Dispatched');
  ok(disp && disp.data.result.isOk, 'two of three committee members can act as root');
  ok((await api.query.system.account(dave.address)).data.free.toBigInt() === 5n * UNIT, 'the root-only change happened');
  await api.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
