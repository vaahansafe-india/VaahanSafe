import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_AGE_MS = 15 * 60_000;

function sign(value: string, secret: string) {
  return createHmac("sha256", secret)
    .update(`vaahansafe:masked-call-report:v1:${value}`)
    .digest("base64url");
}

export function issueMaskedCallReportTicket(
  reportId: string,
  publicId: string,
  vehicleChoice: string | undefined,
  secret: string,
  now = Date.now(),
) {
  const reportRef = sign(reportId, secret);
  const data = Buffer.from(
    JSON.stringify([
      reportRef,
      publicId,
      vehicleChoice ?? null,
      now + MAX_AGE_MS,
    ]),
  ).toString("base64url");
  return `${data}.${sign(data, secret)}`;
}

export function verifyMaskedCallReportTicket(
  value: unknown,
  publicId: string,
  vehicleChoice: string | undefined,
  secret: string,
  now = Date.now(),
): string | null {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]{1,512}\.[A-Za-z0-9_-]{43}$/.test(value)
  )
    return null;
  const [data, signature] = value.split(".") as [string, string];
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(data, secret))))
    return null;
  try {
    const [reportRef, qr, vehicle, expires] = JSON.parse(
      Buffer.from(data, "base64url").toString("utf8"),
    );
    if (
      qr !== publicId ||
      vehicle !== (vehicleChoice ?? null) ||
      !Number.isSafeInteger(expires) ||
      expires <= now ||
      expires > now + MAX_AGE_MS ||
      typeof reportRef !== "string" ||
      !/^[A-Za-z0-9_-]{43}$/.test(reportRef)
    )
      return null;
    return reportRef;
  } catch {
    return null;
  }
}
