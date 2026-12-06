import "server-only";
import { createHmac } from "node:crypto";
import { unstable_cache } from "next/cache";
import type { PublicQrResolution } from "@vaahansafe/qr-core";
import type { createSupabaseQrRepository } from "./supabase-resolver";

export function indianMobile(value: string) {
  const clean = value.trim().replace(/[\s()-]/g, "");
  return /^(?:\+?91|0)?([6-9]\d{9})$/.exec(clean)?.[1];
}

function internalKey() {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= 32
    ? createHmac("sha256", secret).update("vaahansafe:masked-call-worker:v1").digest("hex")
    : null;
}

export async function callWorker(path: "/health" | "/call", data?: object) {
  const key = internalKey();
  const service = process.env.QR_MASKED_CALL_WORKER_URL ||
    (process.env.VERCEL_ENV === "production" || process.env.APP_ENV === "production"
      ? "https://vaahansafe-masked-calls.vaahansafe.workers.dev" : "");
  if (!key || !service) return null;
  const url = new URL(path, service);
  if (url.protocol !== "https:") return null;
  return fetch(url, {
    method: data ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(data ? 25_000 : 1800),
  }).catch(() => null);
}

export const isMaskedCallingAvailable = unstable_cache(
  async () => (await callWorker("/health"))?.ok === true,
  ["qr-masked-call-worker-availability"],
  { revalidate: 30 },
);

export function getMaskedCallContacts(
  resolution: PublicQrResolution,
  repository: ReturnType<typeof createSupabaseQrRepository>,
) {
  const { state, qrId, resolvedVehicleId, profile } = resolution;
  if (state !== "ACTIVE" || !qrId || !resolvedVehicleId || !profile ||
      !repository.canRouteCall(qrId, resolvedVehicleId))
    return [];
  if (!internalKey()) return [];
  return profile.approvedEmergencyContacts
    .filter((contact) => contact.allowCall && indianMobile(contact.phone))
    .map((contact) => ({
      ...contact,
      reference: maskedCallContactReference(qrId, resolvedVehicleId, contact.id),
    }));
}

function maskedCallContactReference(qrId: string, vehicleId: string, contactId: string) {
  const key = internalKey();
  if (!key) throw new Error("Masked call protection unavailable");
  return createHmac("sha256", key).update(JSON.stringify([qrId, vehicleId, contactId])).digest("hex");
}
