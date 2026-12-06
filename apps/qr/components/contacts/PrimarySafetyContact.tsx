import React from "react";
import { VaahanIcon } from "@vaahansafe/icons";
import { ContactAction } from "./ContactAction";
import type { PublicEmergencyContact } from "@vaahansafe/qr-core";

export interface PrimarySafetyContactProps {
  contact: Pick<
    PublicEmergencyContact,
    "name" | "relationship" | "allowMessage"
  >;
  privateCall?: boolean;
}

export function PrimarySafetyContact({
  contact,
  privateCall,
}: PrimarySafetyContactProps) {
  return (
    <div className="space-y-3 border-t border-border pt-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="qr-choice-icon" aria-hidden="true">
          <VaahanIcon name="phone" size={19} />
        </span>
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold">
            {contact.name}
          </h3>
          <p className="mt-0.5 break-words text-xs capitalize text-muted-foreground">
            {contact.relationship} · Primary contact
          </p>
        </div>
      </div>

      <ContactAction
        privateCall={privateCall}
        allowMessage={contact.allowMessage}
      />
    </div>
  );
}
