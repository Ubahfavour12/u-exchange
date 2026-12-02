"use client";
import { signMessage, type Account } from "@/lib/tx.ts";
import { signedBody } from "@/supabase/functions/uex-kyc/signed.ts";

export const KYC_URL =
  process.env.NEXT_PUBLIC_KYC_URL ?? "https://bymmnznfkloyngjrmnzs.supabase.co/functions/v1/uex-kyc";

export type KycStatus = {
  status: "none" | "pending" | "verified" | "rejected"; reject_reason?: string; topup_status?: string;
  verified_at?: string; limit_kobo: number; // per-trade naira limit in kobo (0 = not verified)
};

// shortcut: a connected wallet shows a signature prompt on every call; step 3 adds a sign-once session.
// shortcut: still signs uchain-style requests the server can't verify for EVM wallets yet; step 3 switches the server to EVM signatures.
/** Sends a request signed by the user's wallet. Throws the server's own message on failure. */
export async function callKyc<T>(account: Account, action: string, data: unknown = {}): Promise<T> {
  const res = await fetch(KYC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: await signedBody(account.address, action, data, (message) => signMessage(account, message)),
  });
  const body = await res.json().catch(() => ({ error: "Couldn't reach U-Exchange. Check your connection." }));
  if (!res.ok) throw new Error(body.error ?? "Something went wrong.");
  return body as T;
}

/** Shrinks a phone photo to a JPEG of at most 1600px a side, so uploads stay small (server limit is 3 MB). */
export async function toJpeg(file: File, maxSide = 1600): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** Any file as a data URL (PDF evidence is sent as-is). */
export const fileToDataUrl = (file: File) => new Promise<string>((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => no(new Error("Couldn't read that file."));
  r.readAsDataURL(file);
});
