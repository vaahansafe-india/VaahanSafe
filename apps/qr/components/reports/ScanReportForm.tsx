"use client";

import { useEffect, useId, useRef, useState } from "react";
import Script from "next/script";
import type { SharedScanLocation, ScanReportReason } from "@vaahansafe/qr-core";
import { VaahanIcon } from "@vaahansafe/icons";
import { Checkbox } from "@vaahansafe/ui/components/checkbox";
import { getQrTurnstile } from "../../lib/turnstile-client";
import {
  MaskedCallPanel,
  type MaskedCallContact,
} from "../contacts/MaskedCallPanel";
import { useScanLocation } from "../location/ScanLocationGate";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@vaahansafe/ui/components/dialog";

const reasonLabels: Record<ScanReportReason, string> = {
  PARKING: "Blocked parking",
  EMERGENCY: "Accident or emergency",
  LIGHTS_ON: "Lights left on",
  DAMAGE: "Vehicle damage",
  OTHER: "Other concern",
};

/** Redraw photos to remove original metadata and keep uploads within server limits. */
async function preparePhoto(file: File): Promise<File> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 15 * 1024 * 1024
  )
    throw new Error("Choose a JPEG, PNG or WebP photo smaller than 15 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas"),
      scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the photo.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Could not prepare photo."))),
        "image/jpeg",
        0.78,
      ),
    );
    if (blob.size > 1024 * 1024)
      throw new Error("Please choose a smaller photo.");
    return new File([blob], "vehicle-report.jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

export function ScanReportForm({
  publicId,
  vehicleChoice,
  siteKey,
  maskedCallContacts = [],
  reason,
  onBack,
}: {
  publicId: string;
  vehicleChoice?: string;
  siteKey: string;
  maskedCallContacts?: MaskedCallContact[];
  reason: ScanReportReason;
  onBack: () => void;
}) {
  const [offline, setOffline] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [reference, setReference] = useState("");
  const [maskedCallTicket, setMaskedCallTicket] = useState("");
  const [retryPending, setRetryPending] = useState(false);
  const sending = useRef(false);
  const photoProcessing = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [note, setNote] = useState("");
  const scanLocation = useScanLocation();
  const [location, setLocation] = useState<SharedScanLocation | undefined>(
      scanLocation,
    ),
    [photos, setPhotos] = useState<File[]>([]);
  const [consent, setConsent] = useState(false),
    [token, setToken] = useState(""),
    [scriptReady, setScriptReady] = useState(false);
  const [busy, setBusy] = useState(false),
    [locating, setLocating] = useState(false),
    [preparing, setPreparing] = useState(false);
  const [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const [securityError, setSecurityError] = useState("");
  const [previews, setPreviews] = useState<string[]>([]);
  const formId = useId();
  const container = useRef<HTMLDivElement>(null),
    widget = useRef<string | undefined>(undefined),
    requestId = useRef<string | undefined>(undefined);
  useEffect(() => {
    const turnstile = getQrTurnstile();
    if (!scriptReady || !siteKey || success || !container.current || !turnstile)
      return;
    let id: string;
    try {
      id = turnstile.render(container.current, {
        sitekey: siteKey,
        action: "scan-report",
        size: container.current.clientWidth < 300 ? "compact" : "flexible",
        theme: "auto",
        callback: (value: string) => {
          setToken(value);
          setSecurityError("");
        },
        "expired-callback": () => {
          setToken("");
          setSecurityError(
            "The security check expired. Please retry it before sending.",
          );
        },
        "error-callback": () => {
          setToken("");
          setSecurityError(
            "The security check could not finish. Please retry, or use an approved contact on this page.",
          );
        },
      });
    } catch {
      setSecurityError(
        "The security check could not load. Please refresh this page or use an approved contact on this page.",
      );
      return;
    }
    widget.current = id;
    return () => {
      turnstile.remove(id);
      widget.current = undefined;
      setToken("");
    };
  }, [scriptReady, siteKey, success]);
  useEffect(() => {
    function syncConnection() {
      setOffline(!navigator.onLine);
    }
    syncConnection();
    window.addEventListener("online", syncConnection);
    window.addEventListener("offline", syncConnection);
    return () => {
      window.removeEventListener("online", syncConnection);
      window.removeEventListener("offline", syncConnection);
    };
  }, []);
  useEffect(() => {
    if (heading.current) {
      heading.current.focus({ preventScroll: true });
      const target = heading.current.closest("section") || heading.current;
      target.scrollIntoView({ block: "start", behavior: "auto" });
    }
  }, [success]);
  useEffect(() => {
    const urls = photos.map((photo) => URL.createObjectURL(photo));
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [photos]);
  useEffect(() => {
    if (!siteKey || scriptReady || success) return;
    const timer = setTimeout(
      () =>
        setSecurityError(
          "The security check is taking longer than expected. Please refresh this page or use an approved contact on this page.",
        ),
      15000,
    );
    return () => clearTimeout(timer);
  }, [siteKey, scriptReady, success]);
  function shareLocation() {
    setError("");
    if (!navigator.geolocation) {
      setError(
        "Location is required. Open this QR in a browser with location services enabled.",
      );
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocation({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracy: p.coords.accuracy,
          capturedAt: new Date(p.timestamp).toISOString(),
        });
        setLocating(false);
      },
      (failure) => {
        setError(
          failure.code === 1
            ? "Location access is blocked. Allow location for this site in your browser settings, then try again."
            : failure.code === 3
              ? "Finding your location took too long. Move to an open area and try again."
              : "Your device couldn’t find your location. Check that location services are on, then try again.",
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }
  async function addPhotos(files: FileList | null) {
    if (!files || photoProcessing.current) return;
    photoProcessing.current = true;
    setError("");
    setPreparing(true);
    try {
      if (photos.length + files.length > 3)
        throw new Error(
          "You can add up to three photos. Remove a photo to choose another.",
        );
      // Decode one camera image at a time to limit memory pressure on phones.
      const prepared: File[] = [];
      for (const file of Array.from(files))
        prepared.push(await preparePhoto(file));
      setPhotos((current) => [...current, ...prepared]);
    } catch (e) {
      setError(
        e instanceof DOMException
          ? "This photo could not be opened. Choose another JPEG, PNG or WebP photo."
          : e instanceof Error
            ? e.message
            : "Could not prepare photos. Please choose another photo.",
      );
    } finally {
      setPreparing(false);
      photoProcessing.current = false;
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    if (!location) {
      setError("Share your current location before sending this report.");
      return;
    }
    if (!navigator.onLine) {
      setError(
        "You're offline. Your report hasn't been sent. Reconnect and try again; your details are still here.",
      );
      return;
    }
    if (!consent || !token || !siteKey || preparing || locating) {
      setError(
        "Please agree to share your report and complete the security check before sending.",
      );
      return;
    }
    if (
      location &&
      Date.now() - Date.parse(location.capturedAt) > 5 * 60000 &&
      !retryPending
    ) {
      setError("Your location is out of date. Update it before sending.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      if (!requestId.current) requestId.current = crypto.randomUUID();
      const data = new FormData();
      data.set(
        "report",
        JSON.stringify({
          publicId,
          vehicleChoice,
          requestId: requestId.current,
          reason,
          note,
          consent,
          viewerConsent: consent,
          location,
        }),
      );
      data.set("turnstileToken", token);
      for (const photo of photos) data.append("photos", photo);
      const res = await fetch("/api/scan-reports", {
        method: "POST",
        body: data,
        signal: AbortSignal.timeout(45000),
      });
      const body = await res.json();
      // Only start a fresh request after the server confirms the previous write failed.
      // An ambiguous network error keeps the same ID so a saved report is never duplicated.
      if (body.code === "REPORT_RETRY") {
        requestId.current = undefined;
        setRetryPending(false);
      }
      if (!res.ok || !body.recorded)
        throw new Error(
          body.error || "We couldn’t send your report. Please try again.",
        );
      setSuccess(
        body.notificationQueued
          ? body.emergencyContactsQueued
            ? "WhatsApp alerts are queued for the owner and enabled contacts."
            : reason === "EMERGENCY"
              ? "A WhatsApp alert is queued for the owner. No emergency-contact alerts were queued."
              : "A WhatsApp alert is queued for the owner."
          : "Your report was saved. No WhatsApp alert was queued.",
      );
      if (typeof body.id === "string")
        setReference(
          `RPT-••••${body.id
            .replace(/[^a-z0-9]/gi, "")
            .slice(-6)
            .toUpperCase()}`,
        );
      if (typeof body.maskedCallTicket === "string")
        setMaskedCallTicket(body.maskedCallTicket);
      setRetryPending(false);
      setPhotos([]);
      setLocation(undefined);
    } catch (e) {
      const interrupted =
        e instanceof Error &&
        (e.name === "TimeoutError" ||
          e.name === "AbortError" ||
          e instanceof TypeError);
      if (interrupted) setRetryPending(true);
      setError(
        interrupted
          ? "We couldn't confirm whether your report was received. Retry with the same details so it won't be sent twice."
          : e instanceof Error
            ? e.message
            : "We couldn’t send your report. Please try again.",
      );
    } finally {
      setBusy(false);
      sending.current = false;
      setToken("");
      if (widget.current) getQrTurnstile()?.reset(widget.current);
    }
  }
  const locked =
    busy ||
    preparing ||
    locating ||
    offline ||
    !consent ||
    !token ||
    !siteKey ||
    !location;
  const emergency = reason === "EMERGENCY";

  function removePhoto(index: number) {
    setPhotos((current) => current.filter((_, i) => i !== index));
    setPreviewIndex(null);
  }

  return (
    <section
      id="report-issue"
      aria-labelledby={`${formId}-heading`}
      className="qr-scan-card qr-alert-form"
    >
      {success ? (
        <>
          <div className="qr-alert-receipt">
            <span className="qr-choice-icon" aria-hidden="true">
              <VaahanIcon name="check" size={23} />
            </span>
            <div className="min-w-0 space-y-1">
              <h2
                id={`${formId}-heading`}
                ref={heading}
                tabIndex={-1}
                className="font-serif text-3xl font-semibold"
              >
                Report received
              </h2>
              <p className="text-sm leading-relaxed" role="status">
                {success}
              </p>
              {reference && (
                <p className="font-mono text-xs opacity-80">{reference}</p>
              )}
            </div>
          </div>
          {maskedCallTicket && maskedCallContacts.length > 0 && (
            <MaskedCallPanel
              contacts={maskedCallContacts}
              publicId={publicId}
              vehicleChoice={vehicleChoice}
              siteKey={siteKey}
              reportTicket={maskedCallTicket}
            />
          )}
          <a
            href="#verified-vehicle-title"
            className="qr-action qr-action-secondary justify-self-start"
          >
            Done <VaahanIcon name="check" size={16} />
          </a>
        </>
      ) : (
        <form onSubmit={submit} aria-busy={busy} className="grid min-w-0 gap-4">
          <button
            type="button"
            onClick={onBack}
            disabled={busy || preparing || locating || retryPending}
            className="qr-inline-action justify-self-start"
          >
            <VaahanIcon name="arrow-left" size={17} /> Back
          </button>
          <div className="space-y-1">
            <h2
              id={`${formId}-heading`}
              ref={heading}
              tabIndex={-1}
              className="font-serif text-3xl font-semibold"
            >
              {reasonLabels[reason]}
            </h2>
            <p className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
              <VaahanIcon
                className="mt-0.5 shrink-0"
                name="message"
                size={17}
              />
              WhatsApp to{" "}
              {emergency
                ? "the owner and enabled emergency contacts"
                : "the vehicle owner"}
            </p>
          </div>

          <div className="qr-alert-location">
            <VaahanIcon
              name="map-pin"
              size={21}
              className="shrink-0 text-primary"
            />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">Location</h3>
              <p
                className="mt-0.5 text-xs leading-relaxed text-muted-foreground"
                role="status"
              >
                {location
                  ? `Added · accuracy ±${Math.ceil(location.accuracy)} m`
                  : "Required to send this alert"}
              </p>
            </div>
            <button
              type="button"
              className="qr-action qr-action-secondary"
              onClick={shareLocation}
              disabled={busy || locating || retryPending}
            >
              {locating ? "Finding…" : location ? "Update" : "Share"}
            </button>
          </div>

          <details className="qr-report-details">
            <summary>
              <span>
                Note and photos{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </span>
              <VaahanIcon name="chevron-down" size={17} />
            </summary>
            <fieldset
              disabled={busy || preparing || retryPending}
              className="grid min-w-0 gap-3 pb-3 pt-1"
            >
              <legend className="sr-only">Report attachments</legend>
              <label htmlFor={`${formId}-note`} className="text-sm font-medium">
                Note
              </label>
              <textarea
                id={`${formId}-note`}
                aria-describedby={`${formId}-note-limit`}
                value={note}
                maxLength={300}
                onChange={(event) => setNote(event.target.value)}
                rows={3}
                className="qr-form-field block w-full resize-y p-3 text-base"
                placeholder="What should the recipients know?"
              />
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <span>Photos · {photos.length} of 3</span>
                <span id={`${formId}-note-limit`}>
                  {note.length} / 300 characters
                </span>
              </div>
              <div className="qr-photo-actions">
                <label className="qr-action qr-action-secondary relative cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                  <VaahanIcon name="camera" size={18} /> Camera
                  <input
                    aria-label="Take photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    disabled={photos.length === 3}
                    onChange={(event) => {
                      void addPhotos(event.target.files);
                      event.target.value = "";
                    }}
                    className="sr-only"
                  />
                </label>
                <label className="qr-action qr-action-secondary relative cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                  <VaahanIcon name="add" size={18} /> Add photos
                  <input
                    aria-label="Choose photos"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={photos.length === 3}
                    onChange={(event) => {
                      void addPhotos(event.target.files);
                      event.target.value = "";
                    }}
                    className="sr-only"
                  />
                </label>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                JPEG, PNG or WebP up to 15 MB each. Avoid faces and identity
                documents.
              </p>
            </fieldset>
          </details>

          {preparing && (
            <p role="status" className="text-sm text-muted-foreground">
              Preparing photos…
            </p>
          )}
          {photos.length > 0 && (
            <div
              className="grid grid-cols-3 gap-2"
              aria-label="Attached report photos"
            >
              {previews.map((src, index) => (
                <div
                  key={src}
                  className="relative aspect-square min-w-0 overflow-hidden rounded-lg border border-border bg-muted"
                >
                  <button
                    type="button"
                    className="block h-full w-full"
                    onClick={() => setPreviewIndex(index)}
                    aria-label={`Preview photo ${index + 1}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={src}
                      alt={`Report photo ${index + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    disabled={busy || preparing || retryPending}
                    aria-label={`Remove photo ${index + 1}`}
                    onClick={() => removePhoto(index)}
                    className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center rounded-bl-lg bg-background/95"
                  >
                    <VaahanIcon name="close" size={17} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="qr-alert-consent">
            <Checkbox
              id={`${formId}-consent`}
              className="qr-report-checkbox mt-0.5"
              checked={consent}
              onCheckedChange={(value) => setConsent(value === true)}
              disabled={busy || retryPending}
            />
            <label
              htmlFor={`${formId}-consent`}
              className="cursor-pointer text-sm leading-relaxed"
            >
              Share my report, location and any attachments with{" "}
              {emergency ? "the owner and enabled contacts" : "the owner"}.
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                Anyone with the private link can view the report. The link
                expires after 24 hours and can be revoked sooner.
              </span>
            </label>
          </div>

          {siteKey ? (
            <div className="min-w-0 space-y-2">
              <Script
                src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
                onReady={() => {
                  setScriptReady(true);
                  setSecurityError("");
                }}
                onError={() =>
                  setSecurityError(
                    "The security check could not load. Refresh this page to try again.",
                  )
                }
              />
              <p
                className="flex items-center gap-2 text-sm text-muted-foreground"
                role="status"
              >
                <VaahanIcon
                  name={token ? "shield-check" : "shield"}
                  size={17}
                />
                {token
                  ? "Security check complete"
                  : "Complete the security check"}
              </p>
              <div ref={container} className="min-w-0" />
              {securityError && (
                <div role="alert" className="qr-form-error">
                  <p>{securityError}</p>
                  {widget.current && (
                    <button
                      type="button"
                      className="qr-inline-action"
                      disabled={busy || offline}
                      onClick={() => {
                        setToken("");
                        setSecurityError("");
                        if (widget.current)
                          getQrTurnstile()?.reset(widget.current);
                      }}
                    >
                      Retry check
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p role="status" className="qr-form-error">
              Alerts are unavailable right now. For immediate danger, call 112.
            </p>
          )}

          {offline && (
            <p role="status" className="qr-form-error">
              You’re offline. Reconnect to send your alert.
            </p>
          )}
          {error && (
            <p role="alert" className="qr-form-error">
              {error}
            </p>
          )}
          <button
            type="submit"
            className="qr-action qr-action-primary"
            disabled={locked}
          >
            <VaahanIcon
              name={busy ? "loading" : "arrow-right"}
              size={18}
              className={
                busy ? "animate-spin motion-reduce:animate-none" : undefined
              }
            />
            {busy ? "Sending…" : retryPending ? "Retry send" : "Send alert"}
          </button>
        </form>
      )}

      <Dialog
        open={previewIndex !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewIndex(null);
        }}
      >
        <DialogContent className="qr-safety-dialog">
          <DialogTitle className="pr-10">Photo preview</DialogTitle>
          <DialogDescription>
            {previewIndex !== null
              ? `Photo ${previewIndex + 1} of ${photos.length}`
              : "Report attachment"}
          </DialogDescription>
          {previewIndex !== null && previews[previewIndex] && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previews[previewIndex]}
                alt={`Report photo ${previewIndex + 1}`}
                className="max-h-[55dvh] w-full rounded-lg object-contain"
              />
              <div className="flex flex-wrap justify-between gap-2">
                <button
                  type="button"
                  className="qr-action qr-action-secondary"
                  disabled={previewIndex === 0}
                  aria-label="Previous photo"
                  onClick={() => setPreviewIndex(previewIndex - 1)}
                >
                  <VaahanIcon name="chevron-left" size={18} />
                </button>
                <button
                  type="button"
                  className="qr-action qr-action-secondary"
                  disabled={busy || retryPending}
                  onClick={() => removePhoto(previewIndex)}
                >
                  Remove
                </button>
                <button
                  type="button"
                  className="qr-action qr-action-secondary"
                  disabled={previewIndex === photos.length - 1}
                  aria-label="Next photo"
                  onClick={() => setPreviewIndex(previewIndex + 1)}
                >
                  <VaahanIcon name="chevron-right" size={18} />
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
