"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { SharedScanLocation } from "@vaahansafe/qr-core";
import { VaahanIcon } from "@vaahansafe/icons";
import { EmergencyCallout } from "../shell/EmergencyCallout";

const ScanLocationContext = createContext<SharedScanLocation | undefined>(
  undefined,
);
export const useScanLocation = () => useContext(ScanLocationContext);

export function ScanLocationGate({
  ticket,
  children,
}: {
  ticket: string;
  children: ReactNode;
}) {
  const [location, setLocation] = useState<SharedScanLocation>();
  const [pendingLocation, setPendingLocation] = useState<SharedScanLocation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(value: SharedScanLocation) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/scan-location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket, location: value, consent: true }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json();
      if (!response.ok || body.recorded !== true)
        throw new Error(body.error || "Please retry sharing your location.");
      setLocation(value);
      setPendingLocation(undefined);
    } catch (failure) {
      setError(
        failure instanceof Error && failure.name === "Error"
          ? failure.message
          : "We couldn’t save your location. Check your connection and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  function requestLocation() {
    if (busy) return;
    setError("");
    if (!ticket) {
      setError(
        "Location capture is unavailable. Refresh this page and try again.",
      );
      return;
    }
    if (!navigator.geolocation) {
      setError(
        "This browser cannot share location. Open this QR in Safari or Chrome with location services enabled.",
      );
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const value = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          capturedAt: new Date(position.timestamp).toISOString(),
        };
        setPendingLocation(value);
        void save(value);
      },
      (failure) => {
        setBusy(false);
        setError(
          failure.code === 1
            ? "Location permission is blocked. In your browser’s site settings, allow location for qr.vaahansafe.com, turn on device location services, then retry."
            : failure.code === 3
              ? "Finding your location took too long. Move to an open area and retry."
              : "Your device couldn’t find its location. Turn on location services and retry.",
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  }
  if (location)
    return (
      <ScanLocationContext.Provider value={location}>
        {children}
      </ScanLocationContext.Provider>
    );
  return (
    <div className="qr-location-screen">
      <EmergencyCallout />
      <section
        className="qr-scan-card grid min-w-0 gap-4 p-5 sm:p-7"
        aria-labelledby="scan-location-title"
      >
        <span className="qr-choice-icon">
          <VaahanIcon name="map-pin" size={25} />
        </span>
        <div className="space-y-2">
          <h1
            id="scan-location-title"
            className="font-serif text-3xl sm:text-4xl"
          >
            Share your location
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Allow location to open this vehicle’s safety page. We record your
            approximate city and state for this scan.
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            If you send an alert, its recipients receive the location you
            shared. We only capture location for this visit.
          </p>
        </div>
        {error && (
          <p role="alert" className="qr-form-error">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            pendingLocation &&
            Date.now() - Date.parse(pendingLocation.capturedAt) < 300000
              ? void save(pendingLocation)
              : requestLocation()
          }
          className="qr-action qr-action-primary"
        >
          <VaahanIcon
            name={busy ? "loading" : "map-pin"}
            size={19}
            className={busy ? "animate-spin motion-reduce:animate-none" : ""}
          />
          {busy
            ? "Finding location…"
            : pendingLocation
              ? "Retry location"
              : "Allow location"}
        </button>
        {busy && (
          <p role="status" className="text-xs text-muted-foreground">
            Choose Allow if your browser asks for permission.
          </p>
        )}
      </section>
    </div>
  );
}
