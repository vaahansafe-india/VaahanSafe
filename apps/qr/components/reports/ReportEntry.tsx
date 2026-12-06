"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { VaahanIcon } from "@vaahansafe/icons";
import type { ScanReportReason } from "@vaahansafe/qr-core";
import type { MaskedCallContact } from "../contacts/MaskedCallPanel";

const ReportFlow = dynamic(
  () => import("./ScanReportForm").then((module) => module.ScanReportForm),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        className="qr-scan-card p-5 text-sm text-muted-foreground"
      >
        Opening alert…
      </div>
    ),
  },
);

const commonReasons = [
  {
    value: "EMERGENCY",
    title: "Accident or emergency",
    recipients: "Owner and enabled contacts",
    icon: "alert",
  },
  {
    value: "PARKING",
    title: "Blocked parking",
    recipients: "Vehicle owner",
    icon: "car",
  },
] as const;

const moreReasons = [
  { value: "LIGHTS_ON", title: "Lights left on", icon: "sun" },
  { value: "DAMAGE", title: "Vehicle damage", icon: "alert" },
  { value: "OTHER", title: "Other concern", icon: "info" },
] as const;

export function ReportEntry(props: {
  publicId: string;
  vehicleChoice?: string;
  siteKey: string;
  maskedCallContacts?: MaskedCallContact[];
}) {
  const [reason, setReason] = useState<ScanReportReason | null>(null);
  const entryHeading = useRef<HTMLHeadingElement>(null);

  function back() {
    setReason(null);
    requestAnimationFrame(() => entryHeading.current?.focus());
  }

  if (reason) return <ReportFlow {...props} reason={reason} onBack={back} />;

  return (
    <section
      id="report-issue"
      aria-labelledby="report-entry-title"
      className="qr-scan-card qr-report-entry"
    >
      <header className="space-y-1">
        <h2
          ref={entryHeading}
          tabIndex={-1}
          id="report-entry-title"
          className="font-serif text-3xl font-semibold"
        >
          Send an alert
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Choose what happened to notify people by WhatsApp.
          {props.maskedCallContacts?.length
            ? " A private call is available after you send the alert."
            : ""}
        </p>
      </header>
      <div className="grid gap-2.5">
        {commonReasons.map(({ value, title, recipients, icon }) => (
          <button
            key={value}
            type="button"
            onClick={() => setReason(value)}
            className={
              value === "EMERGENCY"
                ? "qr-report-choice qr-report-choice-urgent"
                : "qr-report-choice"
            }
          >
            <span className="qr-choice-icon">
              <VaahanIcon name={icon} size={21} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{title}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {recipients}
              </span>
            </span>
            <VaahanIcon name="chevron-right" size={18} className="shrink-0" />
          </button>
        ))}
      </div>
      <details className="qr-report-details">
        <summary>
          <span>Other reasons</span>
          <VaahanIcon name="chevron-down" size={17} />
        </summary>
        <div className="grid gap-2 pb-3 pt-1">
          <p className="text-xs text-muted-foreground">
            Alerts go to the vehicle owner.
          </p>
          {moreReasons.map(({ value, title, icon }) => (
            <button
              key={value}
              type="button"
              className="qr-report-choice qr-report-choice-compact"
              onClick={() => setReason(value)}
            >
              <span className="qr-choice-icon">
                <VaahanIcon name={icon} size={18} />
              </span>
              <span className="text-sm font-semibold">{title}</span>
              <VaahanIcon name="chevron-right" size={17} className="shrink-0" />
            </button>
          ))}
        </div>
      </details>
    </section>
  );
}
