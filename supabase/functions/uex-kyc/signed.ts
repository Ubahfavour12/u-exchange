// Shared by the website and the uex-kyc server function: every request is signed by the user's wallet key,
// so the server knows which wallet is asking without passwords or sessions.

/** A signed request older (or further in the future) than this is refused. */
export const MAX_AGE_MS = 5 * 60_000;

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The exact text the wallet signs. `payloadJson` is sent as-is, so both sides hash the same bytes. */
export async function messageFor(action: string, wallet: string, ts: number, payloadJson: string): Promise<string> {
  return `U-Exchange request\naction: ${action}\nwallet: ${wallet}\ntime: ${ts}\ndata: ${await sha256Hex(payloadJson)}`;
}

export const isFresh = (ts: number, now: number) => Number.isFinite(ts) && Math.abs(now - ts) <= MAX_AGE_MS;

/** Nigerian phone in any common form -> +234XXXXXXXXXX, or null. */
export function normalisePhone(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, "");
  const m = d.match(/^(?:\+?234|0)([789][01]\d{8})$/);
  return m ? "+234" + m[1] : null;
}

/** Whole years between an ISO date of birth and `today`. NaN if the date is invalid. */
export function ageOn(dob: string, today: Date): number {
  const m = dob.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return NaN;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const birth = new Date(Date.UTC(y, mo - 1, d));
  if (birth.getUTCMonth() !== mo - 1 || birth.getUTCDate() !== d) return NaN; // e.g. 2000-02-31
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < mo || (today.getUTCMonth() + 1 === mo && today.getUTCDate() < d)) age--;
  return age;
}

/** The JSON body for a request to uex-kyc, signed with `sign` (the wallet's signer, returning hex). */
export async function signedBody(wallet: string, action: string, data: unknown, sign: (message: string) => string) {
  const ts = Date.now();
  const payload = JSON.stringify(data);
  return JSON.stringify({ action, wallet, ts, payload, signature: sign(await messageFor(action, wallet, ts, payload)) });
}
