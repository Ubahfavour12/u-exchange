# U-Exchange plan

U-Exchange is a P2P exchange for Nigerians: buy and sell crypto for naira by bank transfer, with the seller's
coins held in escrow until the buyer has paid. Users keep their own keys.

## Strategy (the order Binance itself followed)

1. **Get users first on existing chains.** Cheap, the coins are already there, users keep their keys.
2. **Grow trust, volume and licensing** (SEC Nigeria registration, audits, insurance).
3. **Then make uchain the home chain:** pegged coins backed by audited reserves, U-Exchange moved onto it,
   and the property fractionalization project there too.

Launching a new chain before there are users means an empty network: no liquidity, nobody running validators,
and everything built and secured alone. uchain stays on GitHub for step 3.

**Custodial (Binance-style) is not the plan.** Holding users' coins is a big decision about money, licensing
and security; raise it explicitly before anything custodial is built.

## Coins: the real coin on its own network (no Binance-pegged copies)

| Coin | Network | Escrow method | Status |
|---|---|---|---|
| ETH | Ethereum | `UExchangeEscrow` contract (native coin) | Contract built and tested; not deployed |
| USDT, USDC | Ethereum | same contract (approved tokens) | Same |
| BNB | BNB Smart Chain | same contract (native coin) | Same |
| USDT, USDC | BNB Smart Chain, Base, Polygon | same contract | Same |
| cNGN (naira stablecoin) | the networks cNGN is officially issued on (check its docs) | same contract | Same |
| USDT (TRC20) | TRON | same contract adapted for TRON (handle USDT-TRC20 quirks) | To build |
| BTC | Bitcoin | 2-of-3 multisig: seller, buyer, U-Exchange; any two can move the coins | To build (hardest) |
| Meme coins | whichever network they live on | added to the approved list later | Later |

Only coins on the approved list can be traded, so fake look-alike tokens are refused.

## Build order

1. **Website on the escrow contract:** coin and network picker, balances, send/receive for every supported coin.
2. **Wallets:** connect an existing wallet (Trust Wallet, MetaMask, Binance Web3 Wallet...) or create a built-in
   U-Exchange wallet (12-word phrase on the device).
3. **Move existing features to these wallets and trades:** KYC (wallet-signed requests), trade limits,
   seller bank accounts, dispute evidence, the server's trade checks.
4. **Test networks:** deploy on Ethereum Sepolia, BNB testnet and Base Sepolia; try every coin with test money.
5. **USDT on TRON.**
6. **Real BTC** via 2-of-3 multisig.
7. **Before real money:** independent security audit, SEC Nigeria registration, automatic NIN checks
   (Dojah or Smile ID), arbiter wallets on hardware, the contract admin as a multisig (e.g. Safe).

## Already built

- Escrow contract with tests: `contracts/` (2-of-3 arbiters, 30-minute payment window, seller-only fee capped
  at 0.5% and set to 0% for launch).
- KYC with staff review, verified-only trading, trade limits (₦200k for 5 days, then ₦5m), seller bank account
  in the verified name, dispute evidence, fee-credit top-ups: currently wired to uchain; moved over in step 3.
