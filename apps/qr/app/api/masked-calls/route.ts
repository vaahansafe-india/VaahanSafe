import { isIP } from "node:net";
import { isQrVehicleChoice, isValidPublicIdFormat, resolvePublicQr } from "@vaahansafe/qr-core";
import { callWorker, getMaskedCallContacts, indianMobile } from "../../../lib/masked-call-service";
import { createSupabaseQrRepository } from "../../../lib/supabase-resolver";
import { verifyScanReportTurnstile } from "../../../lib/verify-scan-report-turnstile";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 35;

const errors: Record<string, string> = {
  INVALID: "Check your mobile number and try again.",
  INVALID_CODE: "This code is incorrect, expired, or already used. Try again or request a new code.",
  LIMITED: "The private call limit was reached. Wait a few minutes or send a WhatsApp alert.",
  UNAVAILABLE: "Private calling is temporarily unavailable. You can still send a WhatsApp alert.",
  CALL_UNCONFIRMED: "We couldn’t confirm the call. If your phone rings from the masked number, answer it. Please wait before trying again.",
  SECURITY_CHECK: "Complete the security check and try again.",
};

function reply(status: number, data: Record<string, unknown>) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function fail(status: number, code: string) {
  return reply(status, { error: errors[code], code });
}

const MAX_BODY_BYTES = 4096;

async function readInput(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.body || Number(request.headers.get("content-length")) > MAX_BODY_BYTES)
    return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== url.origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return fail(403, "SECURITY_CHECK");

  const input = await readInput(request).catch(() => null);
  if (!input ||
      typeof input.publicId !== "string" || !isValidPublicIdFormat(input.publicId) ||
      (input.vehicleChoice !== undefined && !isQrVehicleChoice(input.vehicleChoice)) ||
      typeof input.contactRef !== "string" || !/^[a-f0-9]{64}$/.test(input.contactRef) ||
      typeof input.mobile !== "string" || !/^[6-9]\d{9}$/.test(input.mobile) ||
      (input.action !== "send" && input.action !== "call"))
    return fail(400, "INVALID");

  try {
    if (input.action === "send") {
      const secret = process.env.TURNSTILE_SECRET_KEY;
      if (!secret) return fail(503, "UNAVAILABLE");
      if (!(await verifyScanReportTurnstile({
        token: input.turnstileToken,
        secret,
        requestHostname: url.hostname,
        hostnames: process.env.TURNSTILE_HOSTNAMES || "qr.vaahansafe.com",
        production: process.env.VERCEL_ENV === "production" || process.env.APP_ENV === "production",
        action: "masked-call",
      }))) return fail(403, "SECURITY_CHECK");
    } else if (typeof input.challenge !== "string" ||
               !/^[a-f0-9-]{36}$/.test(input.challenge) ||
               typeof input.code !== "string" || !/^\d{6}$/.test(input.code)) {
      return fail(400, "INVALID_CODE");
    }

    const repository = createSupabaseQrRepository();
    const resolution = await resolvePublicQr(input.publicId, {
      repository,
      vehicleChoice: isQrVehicleChoice(input.vehicleChoice) ? input.vehicleChoice : undefined,
    });
    const contact = getMaskedCallContacts(resolution, repository)
      .find((item) => item.reference === input.contactRef);
    const recipient = contact && indianMobile(contact.phone);
    if (!contact || !recipient)
      return fail(404, "UNAVAILABLE");

    const address = process.env.VERCEL === "1"
      ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
      : request.headers.get("cf-connecting-ip");
    const result = await callWorker("/call", {
      action: input.action,
      caller: input.mobile,
      recipient,
      ip: address && isIP(address) ? address : "unavailable",
      contactRef: contact.reference,
      challenge: input.challenge,
      code: input.code,
    });
    const data = await result?.json().catch(() => null);
    if (input.action === "send" && result?.status === 200 && typeof data?.challenge === "string")
      return reply(200, { challenge: data.challenge });
    if (input.action === "call" && result?.status === 202 && data?.accepted === true)
      return reply(202, { accepted: true });
    if (result?.status === 429) return fail(429, "LIMITED");
    if (result?.status === 400 && data?.code === "INVALID_CODE")
      return fail(400, "INVALID_CODE");
    if (result?.status === 400 && data?.code === "INVALID") return fail(400, "INVALID");
    if (input.action === "call" && (!result || data?.code === "CALL_UNCONFIRMED"))
      return fail(503, "CALL_UNCONFIRMED");
    return fail(503, "UNAVAILABLE");
  } catch {
    console.warn("[QR masked call] Request unavailable");
    return fail(503, "UNAVAILABLE");
  }
}
