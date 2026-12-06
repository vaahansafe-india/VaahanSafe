import { VaahanIcon } from "@vaahansafe/icons";
import { QrIdentityBadge } from "./QrIdentityBadge";
import type { PublicEmergencyProfile } from "@vaahansafe/qr-core";

/** Receives the existing public projection only; an ACTIVE resolution is required. */
export function VerifiedVehicleHero({
  profile,
  publicId,
  visibleCode,
}: {
  profile: PublicEmergencyProfile;
  publicId: string;
  visibleCode?: string;
}) {
  const [name = "", ...details] = profile.vehicleDisplay.split("•");
  const type = profile.vehicleType;
  const label =
    type === "CAR"
      ? "Passenger car"
      : type === "MOTORCYCLE"
        ? "Motorcycle"
        : type === "SCOOTER"
          ? "Scooter"
          : type === "COMMERCIAL"
            ? "Commercial vehicle"
            : "Vehicle";
  return (
    <section
      aria-labelledby="verified-vehicle-title"
      className="qr-vehicle-hero"
    >
      <div className="min-w-0">
        <p className="qr-vehicle-verified">
          <VaahanIcon name="shield-check" size={17} /> Verified vehicle
        </p>
        <h1
          id="verified-vehicle-title"
          className="mt-2 break-words font-serif font-semibold tracking-tight"
        >
          {name.trim()}
        </h1>
        <p className="mt-1 break-words text-sm text-[#cbd8d1]">
          {[...details.map((d) => d.trim()).filter(Boolean), label].join(" · ")}
        </p>
      </div>
      <span className="qr-vehicle-hero-icon" aria-hidden="true">
        <VaahanIcon
          name={
            type === "MOTORCYCLE" || type === "SCOOTER"
              ? "motorcycle"
              : type === "COMMERCIAL"
                ? "truck"
                : "car"
          }
          size={30}
        />
      </span>
      <QrIdentityBadge publicId={publicId} visibleCode={visibleCode} compact />
    </section>
  );
}
