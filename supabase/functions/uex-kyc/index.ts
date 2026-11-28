// U-Exchange KYC server function. Every request is signed by a uchain wallet (see signed.ts).
// Actions: status, submit (user); staff_list, staff_review (wallets in uex_staff);
// sponsor_claim, sponsor_done (the sponsor wallet, from scripts/sponsor.ts on the chain server).
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { cryptoWaitReady, decodeAddress, signatureVerify } from "npm:@polkadot/util-crypto@14.0.3";
import { ageOn, isFresh, messageFor, normalisePhone } from "./signed.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const BUCKET = "uex-kyc";
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
class UserError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST only." });
  try {
    const { action, wallet, ts, payload, signature } = await req.json();
    if (typeof action !== "string" || typeof wallet !== "string" || typeof payload !== "string" || typeof signature !== "string") {
      throw new UserError(400, "Malformed request.");
    }
    try { decodeAddress(wallet); } catch { throw new UserError(400, "Invalid wallet address."); }
    if (!isFresh(Number(ts), Date.now())) throw new UserError(401, "Request expired. Check your phone's date and time.");
    await cryptoWaitReady();
    if (!signatureVerify(await messageFor(action, wallet, Number(ts), payload), signature, wallet).isValid) {
      throw new UserError(401, "Signature check failed.");
    }
    // Each signature is single-use, so a copied request can't be replayed.
    const used = await db.from("uex_used_signatures").insert({ signature });
    if (used.error) throw new UserError(401, "This request was already used.");
    // Expired signatures can't be replayed anyway (time check above), so prune them now and then.
    if (Math.random() < 0.02) await db.from("uex_used_signatures").delete().lt("used_at", new Date(Date.now() - 2 * 60 * 60_000).toISOString());

    const data = JSON.parse(payload);
    switch (action) {
      case "status": return reply(200, await status(wallet));
      case "submit": return reply(200, await submit(wallet, data));
      case "staff_list": await requireStaff(wallet); return reply(200, await staffList());
      case "staff_review": await requireStaff(wallet); return reply(200, await staffReview(wallet, data));
      case "sponsor_claim": requireSponsor(wallet); return reply(200, await sponsorClaim());
      case "sponsor_done": requireSponsor(wallet); return reply(200, await sponsorDone(data));
      default: throw new UserError(400, "Unknown action.");
    }
  } catch (e) {
    if (e instanceof UserError) return reply(e.status, { error: e.message });
    console.error(e);
    return reply(500, { error: "Something went wrong. Please try again." });
  }
});

async function status(wallet: string) {
  const { data, error } = await db.from("uex_kyc").select("status, reject_reason, topup_status, submitted_at").eq("wallet", wallet).maybeSingle();
  if (error) throw error;
  return data ?? { status: "none" };
}

function jpegBytes(dataUrl: unknown, label: string): Uint8Array {
  const m = typeof dataUrl === "string" && dataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new UserError(400, `${label} must be a photo.`);
  const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
  if (bin.length > MAX_IMAGE_BYTES) throw new UserError(400, `${label} is too large.`);
  if (bin[0] !== 0xff || bin[1] !== 0xd8) throw new UserError(400, `${label} isn't a valid JPEG.`);
  return bin;
}

async function submit(wallet: string, d: Record<string, unknown>) {
  const fullName = String(d.fullName ?? "").trim().replace(/\s+/g, " ");
  const dob = String(d.dateOfBirth ?? "");
  const phone = normalisePhone(String(d.phone ?? ""));
  const nin = String(d.nin ?? "").replace(/\s/g, "");
  if (fullName.length < 3 || fullName.length > 120) throw new UserError(400, "Enter your full name as on your ID.");
  const age = ageOn(dob, new Date());
  if (Number.isNaN(age)) throw new UserError(400, "Enter a valid date of birth.");
  if (age < 18) throw new UserError(400, "You must be 18 or older.");
  if (!phone) throw new UserError(400, "Enter a Nigerian phone number.");
  if (!/^\d{11}$/.test(nin)) throw new UserError(400, "NIN must be 11 digits.");
  const idDoc = jpegBytes(d.idPhoto, "ID photo");
  const selfie = jpegBytes(d.selfie, "Selfie");

  const existing = await status(wallet);
  if (existing.status === "pending" || existing.status === "verified") throw new UserError(409, `Your verification is already ${existing.status}.`);

  const stamp = Date.now();
  const idPath = `${wallet}/id-${stamp}.jpg`, selfiePath = `${wallet}/selfie-${stamp}.jpg`;
  for (const [path, bytes] of [[idPath, idDoc], [selfiePath, selfie]] as const) {
    const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "image/jpeg" });
    if (up.error) throw up.error;
  }
  const row = {
    wallet, full_name: fullName, date_of_birth: dob, phone, nin, id_doc_path: idPath, selfie_path: selfiePath,
    status: "pending", reject_reason: null, submitted_at: new Date().toISOString(), reviewed_by: null, reviewed_at: null,
  };
  const { error } = await db.from("uex_kyc").upsert(row);
  if (error) {
    await db.storage.from(BUCKET).remove([idPath, selfiePath]);
    if (error.code === "23505") throw new UserError(409, "This NIN is already linked to another wallet.");
    throw error;
  }
  return { status: "pending" };
}

async function requireStaff(wallet: string) {
  const { data } = await db.from("uex_staff").select("wallet").eq("wallet", wallet).maybeSingle();
  if (!data) throw new UserError(403, "Staff only.");
}

async function staffList() {
  const { data, error } = await db.from("uex_kyc").select("*")
    .or("status.eq.pending,topup_status.eq.failed")
    .order("submitted_at").limit(50);
  if (error) throw error;
  return Promise.all(data.map(async (r) => {
    const { data: urls } = await db.storage.from(BUCKET).createSignedUrls([r.id_doc_path, r.selfie_path], 60);
    return { ...r, id_photo_url: urls?.[0]?.signedUrl, selfie_url: urls?.[1]?.signedUrl };
  }));
}

async function staffReview(reviewer: string, d: Record<string, unknown>) {
  const wallet = String(d.wallet ?? "");
  const reviewed = { reviewed_by: reviewer, reviewed_at: new Date().toISOString() };
  if (d.approve === true) {
    // The sponsor script on the chain server sends the 0.01 UCN fee credit for rows marked waiting_for_chain.
    if (!(await update(wallet, { status: "verified", topup_status: "waiting_for_chain", ...reviewed }, "status", ["pending"]))) {
      throw new UserError(409, "Not pending any more.");
    }
    return { status: "verified" };
  }
  const reason = String(d.reason ?? "").trim().slice(0, 300);
  if (!reason) throw new UserError(400, "Give a reason so the user can fix it.");
  if (!(await update(wallet, { status: "rejected", reject_reason: reason, ...reviewed }, "status", ["pending"]))) {
    throw new UserError(409, "Not pending any more.");
  }
  return { status: "rejected" };
}

function requireSponsor(wallet: string) {
  if (wallet !== Deno.env.get("SPONSOR_ADDRESS")) throw new UserError(403, "Sponsor only.");
}

/** Sponsor script: take every fee credit waiting (or failed earlier). Each row moves to "sending" once, so it is never paid twice. */
async function sponsorClaim() {
  const { data, error } = await db.from("uex_kyc").update({ topup_status: "sending" })
    .eq("status", "verified").in("topup_status", ["waiting_for_chain", "failed"]).select("wallet");
  if (error) throw error;
  return { wallets: data.map((r) => r.wallet) };
}

/** Sponsor script: report the result for one claimed wallet. */
async function sponsorDone(d: Record<string, unknown>) {
  const wallet = String(d.wallet ?? "");
  const fields = d.ok === true
    ? { topup_status: "sent", topup_tx: String(d.tx ?? "").slice(0, 80), topup_error: null }
    : { topup_status: "failed", topup_error: String(d.error ?? "unknown").slice(0, 500) };
  if (!(await update(wallet, fields, "topup_status", ["sending"]))) throw new UserError(409, "Not being sent.");
  return { ok: true };
}

/** Updates the row only while `col` is one of `from`. Returns whether it changed. */
async function update(wallet: string, fields: Record<string, unknown>, col: string, from: string[]) {
  const { data, error } = await db.from("uex_kyc").update(fields).eq("wallet", wallet).in(col, from).select("wallet");
  if (error) throw error;
  return data.length > 0;
}
