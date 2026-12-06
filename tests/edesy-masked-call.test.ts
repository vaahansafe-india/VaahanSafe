import { afterEach, describe, expect, it, vi } from "vitest";
import { startEdesyCall } from "../apps/qr/lib/edesy";
import {
  issueMaskedCallReportTicket,
  verifyMaskedCallReportTicket,
} from "../apps/qr/lib/masked-call-report-ticket";

afterEach(() => vi.unstubAllGlobals());

describe("Edesy masked callbacks", () => {
  it("asks Edesy to end the bridge after exactly 180 seconds and keeps phone data out of the result", async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json(
        {
          data: {
            call_sid: "example-call-id",
            party_a: "9999999998",
            masked_number: "9999999997",
          },
        },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetch);

    await expect(
      startEdesyCall("test-provider-key", "9999999998", "9999999999"),
    ).resolves.toEqual({ status: "ACCEPTED", providerId: "example-call-id" });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      "https://voice-api.edesy.in/v1/masking/calls",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        body: JSON.stringify({
          party_a: "9999999998",
          party_b: "9999999999",
          max_duration_sec: 180,
        }),
      }),
    );
  });

  it("treats a timeout as uncertain and sends the call request only once", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
    vi.stubGlobal("fetch", fetch);
    await expect(
      startEdesyCall("test-provider-key", "9999999998", "9999999999"),
    ).resolves.toEqual({ status: "UNKNOWN" });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("handles wallet rejection as a failed call without returning the provider payload", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            error: { code: "insufficient_balance" },
          },
          { status: 402 },
        ),
      ),
    );
    await expect(
      startEdesyCall("test-provider-key", "9999999998", "9999999999"),
    ).resolves.toEqual({ status: "FAILED" });
  });
});

describe("the alert-to-call grant", () => {
  const secret = "test-secret-for-the-signed-alert-to-call-grant";
  const now = 1730000000000;
  const publicId = "QR-A";
  const vehicle = "vehicle-one";
  const ticket = issueMaskedCallReportTicket(
    "saved-report",
    publicId,
    vehicle,
    secret,
    now,
  );

  it("binds the ticket to the QR and selected vehicle", () => {
    expect(
      verifyMaskedCallReportTicket(ticket, publicId, vehicle, secret, now),
    ).toMatch(/^[\w-]{43}$/);
    expect(
      verifyMaskedCallReportTicket(ticket, "other-qr", vehicle, secret, now),
    ).toBeNull();
    expect(
      verifyMaskedCallReportTicket(
        ticket,
        publicId,
        "other-vehicle",
        secret,
        now,
      ),
    ).toBeNull();
  });

  it("rejects missing, edited and expired tickets", () => {
    const changed = (ticket[0] === "a" ? "b" : "a") + ticket.slice(1);
    expect(
      verifyMaskedCallReportTicket(undefined, publicId, vehicle, secret, now),
    ).toBeNull();
    expect(
      verifyMaskedCallReportTicket(changed, publicId, vehicle, secret, now),
    ).toBeNull();
    expect(
      verifyMaskedCallReportTicket(
        ticket,
        publicId,
        vehicle,
        secret,
        now + 900_000,
      ),
    ).toBeNull();
  });
});
