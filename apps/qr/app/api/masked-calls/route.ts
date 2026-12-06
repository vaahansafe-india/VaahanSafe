import { isIP } from "node:net";
import {
  isQrVehicleChoice,
  isValidPublicIdFormat,
  resolvePublicQr,
} from "@vaahansafe/qr-core";
import {
  getMaskedCallContacts,
  handleMaskedCall,
  indianMobile,
  isMaskedCallingAvailable,
  type MaskedCallAction,
} from "../../../lib/masked-call-service";
import { createSupabaseQrRepository } from "../../../lib/supabase-resolver";
import { verifyScanReportTurnstile } from "../../../lib/verify-scan-report-turnstile";
import { verifyMaskedCallReportTicket } from "../../../lib/masked-call-report-ticket";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 45;

const errors: Record<string, string> = {
  INVALID: "Check your mobile number and try again.",
  INVALID_CODE:
    "This code is incorrect, expired, or already used. Try again or request a new code.",
  OTP_SEND_UNAVAILABLE:
    "We couldn’t send your verification code. Your alert is already queued. Please try again in a minute.",
  LIMITED:
    "Please wait a few minutes before requesting another verification code or call.",
  UNAVAILABLE:
    "Private calling is temporarily unavailable. You can still send a WhatsApp alert.",
  CALL_UNCONFIRMED:
    "We couldn’t confirm the call. If your phone rings from the masked number, answer it. Please wait before trying again.",
  SECURITY_CHECK: "Complete the security check and try again.",
  REPORT_REQUIRED:
    "Send an alert before requesting a private call. The call option is available for 15 minutes after your report.",
};

function reply(status: number, data: Record<string, unknown>) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function fail(status: number, code: string) {
  return reply(status, { error: errors[code], code });
}

const MAX_BODY_BYTES = 4096;

async function readInput(
  request: Request,
): Promise<Record<string, unknown> | null> {
  if (
    !request.body ||
    Number(request.headers.get("content-length")) > MAX_BODY_BYTES
  )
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
  if (
    request.headers.get("origin") !== url.origin ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return fail(403, "SECURITY_CHECK");

  const input = await readInput(request).catch(() => null);
  if (
    !input ||
    typeof input.publicId !== "string" ||
    !isValidPublicIdFormat(input.publicId) ||
    (input.vehicleChoice !== undefined &&
      !isQrVehicleChoice(input.vehicleChoice)) ||
    typeof input.contactRef !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.contactRef) ||
    typeof input.mobile !== "string" ||
    !/^[6-9]\d{9}$/.test(input.mobile) ||
    (input.action !== "send" && input.action !== "call")
  )
    return fail(400, "INVALID");

  try {
    if (!isMaskedCallingAvailable()) return fail(503, "UNAVAILABLE");
    const vehicleChoice = isQrVehicleChoice(input.vehicleChoice)
      ? input.vehicleChoice
      : undefined;
    const reportRef = verifyMaskedCallReportTicket(
      input.reportTicket,
      input.publicId,
      vehicleChoice,
      process.env.SESSION_SECRET!,
    );
    if (!reportRef) return fail(403, "REPORT_REQUIRED");
    let action: MaskedCallAction;
    if (input.action === "send") {
      const secret = process.env.TURNSTILE_SECRET_KEY;
      if (!secret) return fail(503, "UNAVAILABLE");
      if (
        !(await verifyScanReportTurnstile({
          token: input.turnstileToken,
          secret,
          requestHostname: url.hostname,
          hostnames: process.env.TURNSTILE_HOSTNAMES || "qr.vaahansafe.com",
          production:
            process.env.VERCEL_ENV === "production" ||
            process.env.APP_ENV === "production",
          action: "masked-call",
        }))
      )
        return fail(403, "SECURITY_CHECK");
      const address =
        process.env.VERCEL === "1"
          ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
          : request.headers.get("cf-connecting-ip");
      action = {
        action: "send",
        ip: address && isIP(address) ? address : "unavailable",
      };
    } else {
      if (
        typeof input.challenge !== "string" ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
          input.challenge,
        ) ||
        typeof input.code !== "string" ||
        !/^\d{6}$/.test(input.code)
      )
        return fail(400, "INVALID_CODE");
      action = { action: "call", challenge: input.challenge, code: input.code };
    }

    const repository = createSupabaseQrRepository();
    const resolution = await resolvePublicQr(input.publicId, {
      repository,
      vehicleChoice,
    });
    const contact = getMaskedCallContacts(resolution, repository).find(
      (item) => item.reference === input.contactRef,
    );
    const recipient = contact && indianMobile(contact.phone);
    if (!contact || !recipient) return fail(404, "UNAVAILABLE");

    const result = await handleMaskedCall({
      ...action,
      caller: input.mobile,
      recipient,
      contactRef: contact.reference,
      reportRef,
    });
    if (result.kind === "CODE_SENT")
      return reply(200, {
        challenge: result.challenge,
        channel: result.channel,
      });
    if (result.kind === "ACCEPTED") return reply(202, { accepted: true });
    if (result.kind === "LIMITED") return fail(429, result.kind);
    if (result.kind === "INVALID_CODE") return fail(400, result.kind);
    return fail(503, result.kind);
  } catch {
    console.warn("[QR masked call] Request unavailable");
    return fail(503, "UNAVAILABLE");
  }
}
