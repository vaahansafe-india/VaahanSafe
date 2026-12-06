import React from "react";
import { ContactAction } from "./ContactAction";
import type { PublicEmergencyContact } from "@vaahansafe/qr-core";

export interface SecondarySafetyContactProps {
  contact: Pick<
    PublicEmergencyContact,
    "name" | "relationship" | "allowMessage"
  >;
  privateCall?: boolean;
}

export function SecondarySafetyContact({
  contact,
  privateCall,
}: SecondarySafetyContactProps) {
  return (
    <div className="grid min-w-0 gap-3 border-t border-border pt-3">
      <div className="min-w-0">
        <h3 className="break-words text-base font-semibold">{contact.name}</h3>
        <p className="mt-0.5 break-words text-xs capitalize text-muted-foreground">
          {contact.relationship}
        </p>
      </div>

      <ContactAction
        privateCall={privateCall}
        allowMessage={contact.allowMessage}
      />
    </div>
  );
}
