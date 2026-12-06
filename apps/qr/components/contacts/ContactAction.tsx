import React from "react";
import { VaahanIcon } from "@vaahansafe/icons";

export function ContactAction({
  privateCall,
  allowMessage,
}: {
  privateCall?: boolean;
  allowMessage?: boolean;
}) {
  const help = privateCall
    ? "Private callback available after the alert."
    : allowMessage
      ? "Choose Accident or emergency to notify enabled emergency contacts."
      : "Your alert can reach the vehicle owner.";

  return (
    <div className="grid min-w-0 gap-2 sm:justify-items-start">
      <a href="#report-issue" className="qr-action qr-action-secondary">
        <VaahanIcon name="message" size={18} /> Send alert
      </a>
      <p className="text-sm leading-relaxed text-muted-foreground">{help}</p>
    </div>
  );
}
