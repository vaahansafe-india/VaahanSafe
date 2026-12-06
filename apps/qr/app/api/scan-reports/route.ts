import { after, NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { verifyScanReportTurnstile } from "../../../lib/verify-scan-report-turnstile";
import { issueMaskedCallReportTicket } from "../../../lib/masked-call-report-ticket";
import { isMaskedCallingAvailable } from "../../../lib/masked-call-service";
import { getAuthoritativeDatabaseClient } from "@vaahansafe/database";
import { getScanReportObjectStore } from "@vaahansafe/storage";
import {
  isValidPublicIdFormat,
  submitScanReport,
  ScanReportError,
  type ScanReportInput,
  scanLocationLabels,
} from "@vaahansafe/qr-core";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const MAX_REQUEST = 3 * 1024 * 1024 + 32768;

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin)
      return NextResponse.json(
        { error: "Please send the report from the QR safety page." },
        { status: 403 },
      );
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data"))
      return NextResponse.json({ error: "Invalid report." }, { status: 400 });
    if (
      Number(request.headers.get("content-length")) > MAX_REQUEST ||
      !request.body
    )
      return NextResponse.json(
        { error: "Please choose smaller photos." },
        { status: 413 },
      );
    // Bound bytes even for chunked uploads before parsing multipart.
    const reader = request.body.getReader(),
      chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_REQUEST) {
        await reader.cancel();
        return NextResponse.json(
          { error: "Please choose smaller photos." },
          { status: 413 },
        );
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const form = await new Response(bytes, {
      headers: { "content-type": request.headers.get("content-type")! },
    }).formData();
    let input: ScanReportInput;
    try {
      input = JSON.parse(String(form.get("report")));
    } catch {
      return NextResponse.json({ error: "Invalid report." }, { status: 400 });
    }
    if (
      !input ||
      typeof input.publicId !== "string" ||
      !isValidPublicIdFormat(input.publicId)
    )
      return NextResponse.json({ error: "Invalid report." }, { status: 400 });
    const token = form.get("turnstileToken");
    const secret = process.env.TURNSTILE_SECRET_KEY,
      hashKey = process.env.SESSION_SECRET;
    if (!secret || !hashKey || hashKey.length < 32)
      throw new Error("Report protection unavailable");
    const verified = await verifyScanReportTurnstile({
      token,
      secret,
      requestHostname: new URL(request.url).hostname,
      hostnames: process.env.TURNSTILE_HOSTNAMES || "qr.vaahansafe.com",
      production: process.env.NODE_ENV === "production",
    });
    if (!verified) {
      return NextResponse.json(
        { error: "Please complete the security check and try again." },
        { status: 403 },
      );
    }
    const photos = form.getAll("photos");
    if (photos.length > 3 || photos.some((p) => !(p instanceof File)))
      return NextResponse.json(
        { error: "Choose up to three photos." },
        { status: 400 },
      );
    input.photos = await Promise.all(
      (photos as File[]).map(async (p) => ({
        data: new Uint8Array(await p.arrayBuffer()),
        mimeType: p.type,
      })),
    );
    // Use only platform-provided client headers; raw addresses never enter the database.
    const ip =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
      "unavailable";
    const ipHash = createHmac("sha256", hashKey)
      .update(`${new Date().toISOString().slice(0, 10)}:${ip}`)
      .digest("hex");
    const result = await submitScanReport(input, {
      db: getAuthoritativeDatabaseClient(),
      store: getScanReportObjectStore(),
      ipHash,
    });
    // Enrich the report's own event too; it is distinct from the initial page scan.
    // A place-name outage must not lose a saved emergency report or repeat its alerts.
    if (input.location)
      after(async () => {
        try {
          const place = await scanLocationLabels(input.location!);
          await getAuthoritativeDatabaseClient().execute(
            "UPDATE qr_scan_events SET city = ?, state = ?, region = ?, country = ? WHERE id = (SELECT scan_event_id FROM qr_scan_reports WHERE id = ? AND status = 'READY')",
            [place.city, place.state, place.state, place.country, result.id],
          );
        } catch {
          console.warn("[ScanReport] Location label enrichment unavailable");
        }
      });
    return NextResponse.json(
      {
        ...result,
        maskedCallTicket: result.notificationQueued && isMaskedCallingAvailable()
          ? issueMaskedCallReportTicket(result.id, input.publicId, input.vehicleChoice, hashKey)
          : undefined,
        message: result.emergencyContactsQueued
          ? "Your report is saved. Alerts for the owner and eligible emergency contacts are queued."
          : "Your report is saved. The owner notification is queued.",
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof ScanReportError) {
      const status =
        error.code === "INVALID_REPORT" || error.code === "LOCATION_REQUIRED"
          ? 400
          : error.code === "REPORT_COOLDOWN"
            ? 429
            : error.code === "REPORT_UNAVAILABLE"
              ? 404
              : 503;
      return NextResponse.json(
        {
          error:
            error.code === "LOCATION_REQUIRED"
              ? "Share your current location before sending this report."
              : error.code === "REPORT_COOLDOWN"
                ? "A report was already submitted recently. Please wait five minutes before sending another."
                : error.code === "REPORT_RETRY"
                  ? "Your report was not saved. Please wait five minutes, then try again."
                  : error.code === "INVALID_REPORT"
                    ? "Please check your photos and location, then try again."
                    : "We couldn’t send this report right now. Please try again.",
          code: error.code,
        },
        { status },
      );
    }
    console.warn("[ScanReport] Report service unavailable");
    return NextResponse.json(
      { error: "We couldn’t send this report right now. Please try again." },
      { status: 503 },
    );
  }
}
