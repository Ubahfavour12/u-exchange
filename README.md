# U-Exchange

Non-custodial wallet, P2P naira trading and dashboard for uchain.

```bash
npm install
npm test                                              # money maths
NEXT_PUBLIC_UCHAIN_WS=ws://127.0.0.1:9944 npm run dev # needs a running uchain node
```

Not ready for real money yet: seller bank details and KYC need the Supabase project (`supabase/schema.sql`),
the dev faucet (`lib/wallet.ts`) must be removed, and a public uchain RPC endpoint is needed.
