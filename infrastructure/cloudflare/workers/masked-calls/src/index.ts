import { timingSafeEqual, createHmac } from "node:crypto";
import type { D1DatabaseBinding } from "../../../../../packages/database/src/client/d1";
import { Msg91OtpAdapter } from "../../../../../packages/notifications/src/otp";
import { startEdesyCall } from "./edesy";

type Env = {
  DB: D1DatabaseBinding;
  MASKED_CALL_INTERNAL_SECRET?: string;
  EDESY_MASKING_API_KEY?: string;
  MSG91_AUTH_KEY?: string;
  MSG91_OTP_TEMPLATE_ID?: string;
};

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const MOBILE = /^[6-9][0-9]{9}$/;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function authorized(request: Request, secret?: string) {
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return false;
  const supplied = request.headers.get("Authorization") || "";
  const expected = `Bearer ${secret}`;
  return supplied.length === expected.length &&
    Buffer.byteLength(supplied) === expected.length &&
    timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

function digest(secret: string, kind: string, value: string) {
  return createHmac("sha256", secret).update(`${kind}:${value}`).digest("hex");
}

async function handle(request: Request, env: Env) {
  if (!authorized(request, env.MASKED_CALL_INTERNAL_SECRET))
    return reply(404, { code: "UNAVAILABLE" });
  const { pathname } = new URL(request.url);
  const key = env.EDESY_MASKING_API_KEY;
  if (!key?.startsWith("vp_") || !env.MSG91_AUTH_KEY || !env.MSG91_OTP_TEMPLATE_ID)
    return reply(503, { code: "UNAVAILABLE" });
  if (request.method === "GET" && pathname === "/health") {
    await env.DB.prepare("SELECT id FROM masked_call_requests LIMIT 1").bind().first();
    return reply(200, { available: true });
  }
  if (request.method !== "POST" || pathname !== "/call")
    return reply(404, { code: "UNAVAILABLE" });

  // Only a verified QR server can send the actual destination or trusted client IP.
  const input = await request.json() as Record<string, unknown> | null;
  if (!input ||
      typeof input.caller !== "string" || !MOBILE.test(input.caller) ||
      typeof input.recipient !== "string" || !MOBILE.test(input.recipient) ||
      typeof input.contactRef !== "string" || !/^[a-f0-9]{64}$/.test(input.contactRef) ||
      typeof input.ip !== "string" || input.ip.length > 64 ||
      (input.action !== "send" && input.action !== "call"))
    return reply(400, { code: "INVALID" });
  const secret = env.MASKED_CALL_INTERNAL_SECRET!;
  const caller = digest(secret, "caller", input.caller);
  const target = digest(secret, "target", input.recipient);
  const ip = digest(secret, "ip", input.ip);
  const now = Date.now();
  const phone = `+91${input.caller}`;
  const otp = new Msg91OtpAdapter(env.MSG91_AUTH_KEY, env.MSG91_OTP_TEMPLATE_ID, "");
  if (input.action === "send") {
    const id = crypto.randomUUID();
    // One atomic reservation across workers, with no provider work on rejected attempts.
    const reserved = await env.DB.prepare(`
      INSERT INTO masked_call_requests
        (id, qr_hash, target_hash, caller_hash, ip_hash, status, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, 'RESERVED', ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM masked_call_requests WHERE caller_hash = ? AND created_at > ?)
        AND (SELECT COUNT(*) FROM masked_call_requests WHERE caller_hash = ? AND created_at > ?) < 3
        AND (SELECT COUNT(*) FROM masked_call_requests WHERE ip_hash = ? AND created_at > ?) < 10
        AND (SELECT COUNT(*) FROM masked_call_requests WHERE created_at > ?) < 60
      RETURNING id
    `).bind(id, input.contactRef, target, caller, ip, now, now,
      caller, now - MINUTE, caller, now - HOUR, ip, now - 10 * MINUTE, now - MINUTE).first();
    if (!reserved) return reply(429, { code: "LIMITED" });
    const sent = await otp.send({ phone, channel: "SMS", otpLength: 6 }).catch(() => null);
    await env.DB.prepare("UPDATE masked_call_requests SET status = ?, updated_at = ? WHERE id = ?")
      .bind(sent?.success ? "CODE_SENT" : "FAILED", Date.now(), id).run();
    if (!sent?.success) {
      console.warn("[Masked call] OTP delivery unsuccessful");
      return reply(503, { code: "UNAVAILABLE" });
    }
    return reply(200, { challenge: id });
  }

  if (typeof input.challenge !== "string" || !UUID.test(input.challenge) ||
      typeof input.code !== "string" || !/^[0-9]{6}$/.test(input.code))
    return reply(400, { code: "INVALID_CODE" });
  const id = input.challenge;
  // A single in-flight verification per challenge. Stale locks expire after 30 seconds.
  const claimed = await env.DB.prepare(`
    UPDATE masked_call_requests SET status = 'VERIFYING', attempts = attempts + 1, updated_at = ?
    WHERE id = ? AND qr_hash = ? AND caller_hash = ? AND target_hash = ?
      AND created_at > ? AND attempts < 3
      AND (status = 'CODE_SENT' OR (status = 'VERIFYING' AND updated_at < ?))
    RETURNING attempts
  `).bind(now, id, input.contactRef, caller, target, now - 5 * MINUTE, now - 30_000)
    .first<{ attempts: number }>();
  if (!claimed) return reply(400, { code: "INVALID_CODE" });

  const verified = await otp.verify(phone, input.code).catch(() => null);
  if (!verified?.success) {
    await env.DB.prepare(`
      UPDATE masked_call_requests SET status = ?, updated_at = ?
      WHERE id = ? AND status = 'VERIFYING' AND attempts = ?
    `).bind(claimed.attempts === 3 ? "FAILED" : "CODE_SENT", Date.now(), id, claimed.attempts).run();
    return verified ? reply(400, { code: "INVALID_CODE" }) : reply(503, { code: "UNAVAILABLE" });
  }

  const started = Date.now();
  const callSlot = await env.DB.prepare(`
    UPDATE masked_call_requests SET status = 'STARTING', started_at = ?, updated_at = ?
    WHERE id = ? AND status = 'VERIFYING' AND attempts = ? AND created_at > ?
      AND NOT EXISTS (SELECT 1 FROM masked_call_requests WHERE target_hash = ? AND started_at > ?)
      AND (SELECT COUNT(*) FROM masked_call_requests WHERE target_hash = ? AND started_at > ?) < 8
      AND (SELECT COUNT(*) FROM masked_call_requests WHERE started_at > ?) < 45
    RETURNING id
  `).bind(started, started, id, claimed.attempts, started - 5 * MINUTE,
    target, started - MINUTE, target, started - HOUR, started - MINUTE).first();
  if (!callSlot) {
    await env.DB.prepare(`
      UPDATE masked_call_requests SET status = 'FAILED', updated_at = ?
      WHERE id = ? AND status = 'VERIFYING' AND attempts = ?
    `).bind(started, id, claimed.attempts).run();
    return reply(429, { code: "LIMITED" });
  }

  const result = input.caller === input.recipient
    ? { status: "FAILED" as const }
    : await startEdesyCall(key, input.caller, input.recipient);
  // The STARTING claim is already durable. A write failure cannot reopen it.
  await env.DB.prepare("UPDATE masked_call_requests SET status = ?, provider_call_id = ?, updated_at = ? WHERE id = ?")
    .bind(result.status, result.status === "ACCEPTED" ? result.providerId : null, Date.now(), id)
    .run().catch(() => console.error("[Masked call] Final audit update unsuccessful"));
  if (result.status === "ACCEPTED") return reply(202, { accepted: true });
  if (result.status === "UNKNOWN") return reply(503, { code: "CALL_UNCONFIRMED" });
  return reply(503, { code: "UNAVAILABLE" });
}

export default {
  async fetch(request: Request, env: Env) {
    try {
      return await handle(request, env);
    } catch {
      console.error("[Masked call] Request failed");
      return reply(503, { code: "UNAVAILABLE" });
    }
  },
  async scheduled(_event: unknown, env: Env) {
    await env.DB.prepare(`
      DELETE FROM masked_call_requests WHERE id IN (
        SELECT id FROM masked_call_requests WHERE created_at < ? ORDER BY created_at LIMIT 5000
      )
    `).bind(Date.now() - 7 * 24 * HOUR).run();
  },
};
