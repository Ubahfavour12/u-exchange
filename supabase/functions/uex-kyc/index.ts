// U-Exchange private-data server function. Every request is signed by a uchain wallet (see signed.ts).
// Users: status, submit, limits, bank_save, bank_get, trade_bank, evidence_add, evidence_list.
// Staff (wallets in uex_staff): staff_list, staff_review, staff_disputes.
// Sponsor (scripts/sponsor.ts on the chain server): sponsor_claim, sponsor_done, refill_claim.
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { blake2AsU8a, cryptoWaitReady, decodeAddress, encodeAddress, signatureVerify } from "npm:@polkadot/util-crypto@14.0.3";
import {
  ageOn, type ChainTrade, decodeTrade, isFresh, messageFor, namesMatch, normalisePhone, tradeLimitKobo, tradeStorageKey,
} from "./signed.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const KYC_BUCKET = "uex-kyc", EVIDENCE_BUCKET = "uex-evidence";
const MAX_IMAGE_BYTES = 3 * 1024 * 1024, MAX_EVIDENCE_BYTES = 5 * 1024 * 1024, MAX_EVIDENCE_PER_PARTY = 10;
const EVIDENCE_KINDS = ["bank_statement", "transfer_receipt", "chat_screenshot"];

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
      case "limits": return reply(200, await limits(data));
      case "bank_save": return reply(200, await bankSave(wallet, data));
      case "bank_get": return reply(200, await bankGet(wallet));
      case "trade_bank": return reply(200, await tradeBank(wallet, data));
      case "evidence_add": return reply(200, await evidenceAdd(wallet, data));
      case "evidence_list": return reply(200, await evidenceList(wallet, data));
      case "staff_list": await requireStaff(wallet); return reply(200, await staffList());
      case "staff_review": await requireStaff(wallet); return reply(200, await staffReview(wallet, data));
      case "staff_disputes": await requireStaff(wallet); return reply(200, await staffDisputes());
      case "sponsor_claim": requireSponsor(wallet); return reply(200, await sponsorClaim());
      case "sponsor_done": requireSponsor(wallet); return reply(200, await sponsorDone(data));
      case "refill_claim": requireSponsor(wallet); return reply(200, await refillClaim(data));
      default: throw new UserError(400, "Unknown action.");
    }
  } catch (e) {
    if (e instanceof UserError) return reply(e.status, { error: e.message });
    console.error(e);
    return reply(500, { error: "Something went wrong. Please try again." });
  }
});

// ---------- KYC ----------

async function status(wallet: string) {
  const { data, error } = await db.from("uex_kyc")
    .select("status, reject_reason, topup_status, submitted_at, verified_at, limit_override_kobo").eq("wallet", wallet).maybeSingle();
  if (error) throw error;
  if (!data) return { status: "none", limit_kobo: 0 };
  const { limit_override_kobo, ...rest } = data;
  return { ...rest, limit_kobo: tradeLimitKobo(data.verified_at, Date.now(), limit_override_kobo) };
}

function fileBytes(dataUrl: unknown, label: string, types: string[], max: number): { bytes: Uint8Array; type: string } {
  const m = typeof dataUrl === "string" && dataUrl.match(/^data:([a-z/]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!m || !types.includes(m[1])) throw new UserError(400, `${label} must be a ${types.includes("application/pdf") ? "photo or PDF" : "photo"}.`);
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  if (bytes.length > max) throw new UserError(400, `${label} is too large.`);
  const ok = m[1] === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 : new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
  if (!ok) throw new UserError(400, `${label} is damaged or not what it says.`);
  return { bytes, type: m[1] };
}

// shortcut: no ID provider chosen yet (Dojah or Smile ID), so every application is flagged for staff. Call the provider here.
async function providerCheck(_a: { fullName: string; dob: string; nin: string; phone: string }): Promise<{ pass: true } | { pass: false; reason: string }> {
  return { pass: false, reason: "No automatic NIN check yet: please review by hand." };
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
  const idDoc = fileBytes(d.idPhoto, "ID photo", ["image/jpeg"], MAX_IMAGE_BYTES).bytes;
  const selfie = fileBytes(d.selfie, "Selfie", ["image/jpeg"], MAX_IMAGE_BYTES).bytes;

  const existing = await status(wallet);
  if (existing.status === "pending" || existing.status === "verified") throw new UserError(409, `Your verification is already ${existing.status}.`);

  const stamp = Date.now();
  const idPath = `${wallet}/id-${stamp}.jpg`, selfiePath = `${wallet}/selfie-${stamp}.jpg`;
  for (const [path, bytes] of [[idPath, idDoc], [selfiePath, selfie]] as const) {
    const up = await db.storage.from(KYC_BUCKET).upload(path, bytes, { contentType: "image/jpeg" });
    if (up.error) throw up.error;
  }
  const check = await providerCheck({ fullName, dob, nin, phone });
  const now = new Date().toISOString();
  const row = {
    wallet, full_name: fullName, date_of_birth: dob, phone, nin, id_doc_path: idPath, selfie_path: selfiePath, submitted_at: now,
    reject_reason: null, reviewed_by: check.pass ? "provider" : null, reviewed_at: check.pass ? now : null,
    ...(check.pass
      ? { status: "verified", verified_at: now, flag_reason: null, topup_status: "waiting_for_chain" }
      : { status: "pending", flag_reason: check.reason }),
  };
  const { error } = await db.from("uex_kyc").upsert(row);
  if (error) {
    await db.storage.from(KYC_BUCKET).remove([idPath, selfiePath]);
    if (error.code === "23505") throw new UserError(409, "This NIN is already linked to another wallet.");
    throw error;
  }
  return { status: row.status };
}

/** Per-trade limits of other wallets (no personal data), so the P2P page can cap each offer. */
async function limits(d: Record<string, unknown>) {
  const wallets = Array.isArray(d.wallets) ? d.wallets.filter((w) => typeof w === "string").slice(0, 100) : [];
  if (!wallets.length) return {};
  const { data, error } = await db.from("uex_kyc").select("wallet, verified_at, limit_override_kobo").eq("status", "verified").in("wallet", wallets);
  if (error) throw error;
  const now = Date.now();
  return Object.fromEntries(wallets.map((w) => {
    const r = data.find((x) => x.wallet === w);
    return [w, r ? tradeLimitKobo(r.verified_at, now, r.limit_override_kobo) : 0];
  }));
}

async function requireStaff(wallet: string) {
  const { data } = await db.from("uex_staff").select("wallet").eq("wallet", wallet).maybeSingle();
  if (!data) throw new UserError(403, "Staff only.");
}

/** Applications the provider flagged (today: all of them), plus fee credits that failed. */
async function staffList() {
  const { data, error } = await db.from("uex_kyc").select("*")
    .or("status.eq.pending,topup_status.eq.failed")
    .order("submitted_at").limit(50);
  if (error) throw error;
  return Promise.all(data.map(async (r) => {
    const { data: urls } = await db.storage.from(KYC_BUCKET).createSignedUrls([r.id_doc_path, r.selfie_path], 60);
    return { ...r, id_photo_url: urls?.[0]?.signedUrl, selfie_url: urls?.[1]?.signedUrl };
  }));
}

async function staffReview(reviewer: string, d: Record<string, unknown>) {
  const wallet = String(d.wallet ?? "");
  const now = new Date().toISOString();
  const reviewed = { reviewed_by: reviewer, reviewed_at: now };
  if (d.approve === true) {
    // The sponsor script on the chain server sends the 0.01 UCN fee credit for rows marked waiting_for_chain.
    if (!(await update(wallet, { status: "verified", verified_at: now, topup_status: "waiting_for_chain", ...reviewed }, "status", ["pending"]))) {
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

// ---------- Bank account ----------

async function verifiedName(wallet: string): Promise<string> {
  const { data } = await db.from("uex_kyc").select("full_name, status").eq("wallet", wallet).maybeSingle();
  if (data?.status !== "verified") throw new UserError(403, "Verify your identity first.");
  return data.full_name;
}

async function bankSave(wallet: string, d: Record<string, unknown>) {
  const name = await verifiedName(wallet);
  const bankName = String(d.bankName ?? "").trim();
  const accountNumber = String(d.accountNumber ?? "").replace(/\s/g, "");
  const accountName = String(d.accountName ?? "").trim().replace(/\s+/g, " ");
  if (bankName.length < 2 || bankName.length > 80) throw new UserError(400, "Choose your bank.");
  if (!/^\d{10}$/.test(accountNumber)) throw new UserError(400, "Account number must be 10 digits.");
  if (!namesMatch(accountName, name)) throw new UserError(400, `The account name must match your verified name: ${name}.`);
  const { error } = await db.from("uex_bank_accounts").upsert({
    wallet, bank_name: bankName, account_number: accountNumber, account_name: accountName, updated_at: new Date().toISOString(),
  });
  if (error) throw error;
  return { ok: true };
}

async function bankGet(wallet: string) {
  const { data, error } = await db.from("uex_bank_accounts").select("bank_name, account_number, account_name").eq("wallet", wallet).maybeSingle();
  if (error) throw error;
  return data ?? null;
}

// ---------- Trades (read straight from uchain) ----------

async function chainTrade(rawId: unknown): Promise<ChainTrade & { id: number }> {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id < 0) throw new UserError(400, "Bad trade number.");
  const rpc = Deno.env.get("UCHAIN_RPC");
  if (!rpc) throw new UserError(503, "U-Exchange isn't connected to uchain yet. Try again later.");
  const res = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "state_getStorage", params: [tradeStorageKey(id, (b) => blake2AsU8a(b, 128))] }),
  });
  const j = await res.json();
  if (!j.result) throw new UserError(404, "Trade not found.");
  return { id, ...decodeTrade(j.result, (pub) => encodeAddress(pub, 42)) };
}

const OPEN = ["Open", "Paid", "Disputed"];

/** The seller's account, shown only to this trade's buyer while the trade is open. */
async function tradeBank(wallet: string, d: Record<string, unknown>) {
  const t = await chainTrade(d.tradeId);
  if (t.buyer !== wallet) throw new UserError(403, "Only the buyer of this trade can see the seller's account.");
  if (!OPEN.includes(t.status)) throw new UserError(403, "This trade is finished.");
  const bank = await bankGet(t.seller);
  if (!bank) throw new UserError(404, "The seller hasn't added a bank account. Cancel this trade.");
  return bank;
}

async function evidenceAdd(wallet: string, d: Record<string, unknown>) {
  const t = await chainTrade(d.tradeId);
  if (t.buyer !== wallet && t.seller !== wallet) throw new UserError(403, "Only the buyer or seller can add evidence.");
  if (t.status !== "Paid" && t.status !== "Disputed") throw new UserError(409, "Evidence can only be added once the buyer has marked the trade paid.");
  const kind = String(d.kind ?? "");
  if (!EVIDENCE_KINDS.includes(kind)) throw new UserError(400, "Choose what kind of evidence this is.");
  const { count } = await db.from("uex_evidence").select("id", { count: "exact", head: true }).eq("trade_id", t.id).eq("wallet", wallet);
  if ((count ?? 0) >= MAX_EVIDENCE_PER_PARTY) throw new UserError(409, `You can add up to ${MAX_EVIDENCE_PER_PARTY} items per trade.`);
  const file = fileBytes(d.file, "File", ["image/jpeg", "application/pdf"], MAX_EVIDENCE_BYTES);
  const path = `${t.id}/${wallet}-${Date.now()}.${file.type === "application/pdf" ? "pdf" : "jpg"}`;
  const up = await db.storage.from(EVIDENCE_BUCKET).upload(path, file.bytes, { contentType: file.type });
  if (up.error) throw up.error;
  const { error } = await db.from("uex_evidence").insert({ trade_id: t.id, wallet, kind, path, note: String(d.note ?? "").slice(0, 500) || null });
  if (error) { await db.storage.from(EVIDENCE_BUCKET).remove([path]); throw error; }
  return { ok: true };
}

async function withUrls(rows: { path: string }[]) {
  if (!rows.length) return [];
  const { data: urls } = await db.storage.from(EVIDENCE_BUCKET).createSignedUrls(rows.map((r) => r.path), 300);
  return rows.map((r, i) => ({ ...r, url: urls?.[i]?.signedUrl }));
}

/** A party sees their own evidence; staff see everything. */
async function evidenceList(wallet: string, d: Record<string, unknown>) {
  const staff = (await db.from("uex_staff").select("wallet").eq("wallet", wallet).maybeSingle()).data;
  const t = staff ? { id: Number(d.tradeId) } : await chainTrade(d.tradeId);
  if (!staff && "buyer" in t && t.buyer !== wallet && t.seller !== wallet) throw new UserError(403, "Not your trade.");
  let q = db.from("uex_evidence").select("id, wallet, kind, note, path, created_at").eq("trade_id", t.id).order("created_at");
  if (!staff) q = q.eq("wallet", wallet);
  const { data, error } = await q;
  if (error) throw error;
  return withUrls(data);
}

/** Disputed trades with all their evidence, for the arbiters. */
async function staffDisputes() {
  const { data, error } = await db.from("uex_evidence").select("id, trade_id, wallet, kind, note, path, created_at")
    .order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  const ids = [...new Set(data.map((r) => Number(r.trade_id)))];
  const out = [];
  for (const id of ids) {
    const t = await chainTrade(id).catch(() => null);
    if (t && t.status !== "Disputed") continue;
    out.push({ trade: t ?? { id, status: "unknown (chain not connected)" }, evidence: await withUrls(data.filter((r) => Number(r.trade_id) === id)) });
  }
  return out;
}

// ---------- Sponsor (fee credits) ----------

function requireSponsor(wallet: string) {
  if (wallet !== Deno.env.get("SPONSOR_ADDRESS")) throw new UserError(403, "Sponsor only.");
}

/** Take every first fee credit waiting (or failed earlier). Each row moves to "sending" once, so it is never paid twice. */
async function sponsorClaim() {
  const { data, error } = await db.from("uex_kyc").update({ topup_status: "sending" })
    .eq("status", "verified").in("topup_status", ["waiting_for_chain", "failed"]).select("wallet");
  if (error) throw error;
  return { wallets: data.map((r) => r.wallet) };
}

async function sponsorDone(d: Record<string, unknown>) {
  const wallet = String(d.wallet ?? "");
  const fields = d.ok === true
    ? { topup_status: "sent", topup_tx: String(d.tx ?? "").slice(0, 80), topup_error: null }
    : { topup_status: "failed", topup_error: String(d.error ?? "unknown").slice(0, 500) };
  if (!(await update(wallet, fields, "topup_status", ["sending"]))) throw new UserError(409, "Not being sent.");
  return { ok: true };
}

/** After a qualifying completed trade: allow one fee-credit refill per verified wallet per day (atomic). */
async function refillClaim(d: Record<string, unknown>) {
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  const { data, error } = await db.from("uex_kyc").update({ last_refill_at: new Date().toISOString() })
    .eq("wallet", String(d.wallet ?? "")).eq("status", "verified")
    .or(`last_refill_at.is.null,last_refill_at.lt.${dayAgo}`).select("wallet");
  if (error) throw error;
  return { ok: data.length > 0 };
}

/** Updates the row only while `col` is one of `from`. Returns whether it changed. */
async function update(wallet: string, fields: Record<string, unknown>, col: string, from: string[]) {
  const { data, error } = await db.from("uex_kyc").update(fields).eq("wallet", wallet).in(col, from).select("wallet");
  if (error) throw error;
  return data.length > 0;
}
