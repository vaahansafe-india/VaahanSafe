import React from "react";
import { VerifiedVehicleHero } from "../identity/VerifiedVehicleHero";
import { ProjectionBoundary } from "../projection/ProjectionBoundary";
import { SafetyField } from "../projection/SafetyField";
import { MedicalInformation } from "../projection/MedicalInformation";
import { PrimarySafetyContact } from "../contacts/PrimarySafetyContact";
import { SecondarySafetyContact } from "../contacts/SecondarySafetyContact";
import type { PublicQrResolution } from "@vaahansafe/qr-core";
import { ReportEntry } from "../reports/ReportEntry";
import type { MaskedCallContact } from "../contacts/MaskedCallPanel";
import { EmergencyCallout } from "../shell/EmergencyCallout";

export interface ActiveSafetyViewProps {
  resolution: PublicQrResolution;
  maskedCallContacts?: (MaskedCallContact & { id: string })[];
}

export function ActiveSafetyView({
  resolution,
  maskedCallContacts = [],
}: ActiveSafetyViewProps) {
  const { publicId, visibleCode, profile } = resolution;

  if (!profile) {
    return null;
  }

  const primaryContact = profile.approvedEmergencyContacts[0];
  const secondaryContacts = profile.approvedEmergencyContacts.slice(1);
  const privateContactIds = new Set(maskedCallContacts.map(({ id }) => id));
  const siteKey =
    process.env.TURNSTILE_SITE_KEY ||
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
    "";

  return (
    <div className="w-full min-w-0 space-y-4 sm:space-y-5">
      <VerifiedVehicleHero
        profile={profile}
        publicId={publicId}
        visibleCode={visibleCode}
      />

      <EmergencyCallout />

      <div className="qr-scan-grid">
        <ReportEntry
          publicId={publicId}
          vehicleChoice={resolution.vehicleChoice}
          siteKey={siteKey}
          maskedCallContacts={maskedCallContacts.map(
            ({ reference, name, relationship }) => ({
              reference,
              name,
              relationship,
            }),
          )}
        />
        <div className="min-w-0 space-y-4 sm:space-y-5">
          <section
            id="emergency-contacts"
            aria-labelledby="emergency-contacts-title"
            className="qr-scan-card scroll-mt-24 space-y-3 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5">
              <h2
                id="emergency-contacts-title"
                className="font-serif text-2xl font-semibold text-foreground"
              >
                Emergency contacts
              </h2>
              <span className="text-xs text-muted-foreground">
                {profile.approvedEmergencyContacts.length} approved{" "}
                {profile.approvedEmergencyContacts.length === 1
                  ? "contact"
                  : "contacts"}
              </span>
            </div>

            {primaryContact ? (
              <div className="space-y-2.5">
                <PrimarySafetyContact
                  contact={primaryContact}
                  privateCall={privateContactIds.has(primaryContact.id)}
                />

                {secondaryContacts.map((contact, idx) => (
                  <SecondarySafetyContact
                    key={contact.id || idx}
                    contact={contact}
                    privateCall={privateContactIds.has(contact.id)}
                  />
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-xl border border-dashed border-border/80 text-center text-xs text-muted-foreground">
                No emergency contacts have been enabled for this vehicle.
              </div>
            )}
          </section>
          <ProjectionBoundary>
            <SafetyField
              label="Registered Owner"
              value={profile.approvedOwnerDisplayName}
            />
            <SafetyField
              label="Blood Group"
              value={profile.bloodGroup}
              isBloodGroup
            />
            <MedicalInformation notes={profile.approvedSafetyNotes} />
          </ProjectionBoundary>
        </div>
      </div>
    </div>
  );
}
