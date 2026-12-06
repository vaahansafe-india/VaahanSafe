import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import {
  getOtpDeliveryAvailability,
  Msg91OtpAdapter,
} from "@vaahansafe/notifications";
import type { PublicQrResolution } from "@vaahansafe/qr-core";
import type { createSupabaseQrRepository } from "./supabase-resolver";
import { createMaskedCallStore } from "./masked-call-store";
import { startEdesyCall } from "./edesy";

export function indianMobile(value: string) {
  const clean = value.trim().replace(/[\s()-]/g, "");
  return /^(?:\+?91|0)?([6-9]\d{9})$/.exec(clean)?.[1];
}

function protectionKey() {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= 32
    ? createHmac("sha256", secret)
        .update("vaahansafe:masked-call:v1")
        .digest("hex")
    : null;
}

export function isMaskedCallingAvailable() {
  return (
    process.env.EDESY_MASKING_ENABLED?.trim() === "true" &&
    /^vp_[a-zA-Z0-9_-]+$/.test(process.env.EDESY_MASKING_API_KEY || "") &&
    Boolean(protectionKey() && process.env.TURNSTILE_SECRET_KEY) &&
    getOtpDeliveryAvailability().SMS
  );
}

export function getMaskedCallContacts(
  resolution: PublicQrResolution,
  repository: ReturnType<typeof createSupabaseQrRepository>,
) {
  const { state, qrId, resolvedVehicleId, profile } = resolution;
  if (
    state !== "ACTIVE" ||
    !qrId ||
    !resolvedVehicleId ||
    !profile ||
    !repository.canRouteCall(qrId, resolvedVehicleId)
  )
    return [];
  const key = protectionKey();
  if (!key) return [];
  return profile.approvedEmergencyContacts
    .filter((contact) => contact.allowCall && indianMobile(contact.phone))
    .map((contact) => ({
      ...contact,
      reference: hash(
        key,
        "contact",
        JSON.stringify([qrId, resolvedVehicleId, contact.id]),
      ),
    }));
}

function hash(key: string, kind: string, value: string) {
  return createHmac("sha256", key).update(`${kind}:${value}`).digest("hex");
}

export type MaskedCallAction =
  | { action: "send"; ip: string }
  | { action: "call"; challenge: string; code: string };

export async function handleMaskedCall(
  input: {
    caller: string;
    recipient: string;
    contactRef: string;
    reportRef: string;
  } & MaskedCallAction,
): Promise<
  | { kind: "CODE_SENT"; challenge: string }
  | {
      kind:
        | "ACCEPTED"
        | "INVALID_CODE"
        | "LIMITED"
        | "UNAVAILABLE"
        | "CALL_UNCONFIRMED";
    }
> {
  const key = protectionKey();
  if (!key || !isMaskedCallingAvailable()) return { kind: "UNAVAILABLE" };
  const store = createMaskedCallStore();
  const otp = new Msg91OtpAdapter();
  const phone = `+91${input.caller}`;
  const challenge = input.action === "send" ? randomUUID() : input.challenge;
  const target = hash(key, "target", input.recipient);
  const binding = {
    p_id: challenge,
    p_contact_ref: hash(
      key,
      "report-contact",
      JSON.stringify([input.reportRef, input.contactRef]),
    ),
    p_caller: hash(key, "caller", input.caller),
    p_target: target,
  };
  if (input.action === "send") {
    if (!(await store.reserve(binding, hash(key, "ip", input.ip))))
      return { kind: "LIMITED" };
    const result = await otp
      .send({ phone, channel: "SMS", otpLength: 6 })
      .catch(() => null);
    await store.update(
      challenge,
      "RESERVED",
      result?.success ? "CODE_SENT" : "FAILED",
    );
    return result?.success
      ? { kind: "CODE_SENT", challenge }
      : { kind: "UNAVAILABLE" };
  }

  const attempt = await store.claim(binding);
  if (!attempt) return { kind: "INVALID_CODE" };
  const verified = await otp.verify(phone, input.code).catch(() => null);
  if (!verified?.success) {
    await store.update(
      challenge,
      "VERIFYING",
      attempt === 3 ? "FAILED" : "CODE_SENT",
      { attempt },
    );
    return { kind: verified ? "INVALID_CODE" : "UNAVAILABLE" };
  }

  const distinct = input.caller !== input.recipient;
  if (!distinct || !(await store.start(challenge, attempt, target))) {
    await store.update(challenge, "VERIFYING", "FAILED", { attempt });
    return { kind: distinct ? "LIMITED" : "UNAVAILABLE" };
  }

  // The committed STARTING transition is single-use, even if the provider response is lost.
  const result = await startEdesyCall(
    process.env.EDESY_MASKING_API_KEY!,
    input.caller,
    input.recipient,
  );
  await store
    .update(challenge, "STARTING", result.status, {
      providerId: result.status === "ACCEPTED" ? result.providerId : undefined,
    })
    .catch(() =>
      console.warn("[QR masked call] Final audit update unavailable"),
    );
  return {
    kind:
      result.status === "FAILED"
        ? "UNAVAILABLE"
        : result.status === "UNKNOWN"
          ? "CALL_UNCONFIRMED"
          : "ACCEPTED",
  };
}
