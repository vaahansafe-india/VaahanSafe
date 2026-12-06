import { VaahanIcon } from "@vaahansafe/icons";

export function EmergencyCallout() {
  return (
    <aside className="qr-emergency-callout" aria-label="Emergency services">
      <div className="flex min-w-0 items-center gap-3">
        <VaahanIcon name="shield-alert" size={21} className="shrink-0" />
        <p className="text-sm font-semibold">Someone in immediate danger?</p>
      </div>
      <a href="tel:112" className="qr-emergency-dial">
        <VaahanIcon name="phone" size={17} /> Call 112
      </a>
    </aside>
  );
}
