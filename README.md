# U-Exchange

Non-custodial wallet, P2P naira trading and dashboard for uchain.

```bash
npm install
npm test                                              # money maths
NEXT_PUBLIC_UCHAIN_WS=ws://127.0.0.1:9944 npm run dev # needs a running uchain node
```

Not ready for real money yet: seller bank details and KYC need the Supabase project (`supabase/schema.sql`),
the dev faucet (`lib/wallet.ts`) must be removed, and a public uchain RPC endpoint is needed.

## Rules (test version)
- KYC: an ID provider checks each application first; staff review only flagged ones (no provider yet, so all).
- Trading needs verification (enforced in the website and server function; not yet on-chain).
- Per-trade limit: ₦200,000 for 5 days after verification, then ₦5m. Staff can raise one person's limit
  with `uex_kyc.limit_override_kobo`.
- Seller bank account must be in the verified name; only the buyer of an open trade sees it (checked on uchain).
- Fee credit: 0.01 UCN after KYC; refilled to 0.01 after a completed trade of ₦5,000+, at most once a day.
- Disputes: evidence first (bank statement strong, receipt OK, chat screenshots supporting only); 2 of 3 arbiters decide.
- Trading fee: 0% during launch (later 0.5%, sellers only).
