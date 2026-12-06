export const MASKED_CALL_DURATION_SECONDS = 180;
const ENDPOINT = "https://voice-api.edesy.in/v1/masking/calls";

/** Edesy dials the verified scanner first, then rings the approved contact. */
export async function startEdesyCall(
  key: string,
  caller: string,
  recipient: string,
): Promise<{ status: "ACCEPTED"; providerId: string } | { status: "FAILED" | "UNKNOWN" }> {
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        party_a: caller,
        party_b: recipient,
        max_duration_sec: MASKED_CALL_DURATION_SECONDS,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status !== 201) {
      console.warn("[Masked call] Edesy request unsuccessful", { status: response.status });
      return { status: response.status >= 500 || response.ok ? "UNKNOWN" : "FAILED" };
    }
    const body = await response.json() as { data?: { call_sid?: unknown } };
    const providerId = body.data?.call_sid;
    if (typeof providerId === "string" && /^[A-Za-z0-9_-]{8,100}$/.test(providerId))
      return { status: "ACCEPTED", providerId };
  } catch {
    console.warn("[Masked call] Edesy request outcome could not be confirmed");
  }
  // A timeout can happen after Edesy has accepted the request. Never retry the POST.
  return { status: "UNKNOWN" };
}
