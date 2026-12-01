import "./globals.css";
import type { ReactNode } from "react";
import { Providers } from "@/components/Providers.tsx";
import { Header } from "@/components/Header.tsx";

export const metadata = {
  title: "U-Exchange: buy and sell crypto for naira",
  description: "Your own wallet. Trade USDT, ETH, BNB, cNGN and more for naira person-to-person, with coins held in on-chain escrow.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <Header />
          <main>{children}</main>
          <footer className="footer">
            <div className="wrap">
              <strong>U-Exchange</strong>: you hold your own keys, we can never move your coins or recover your recovery phrase.
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
