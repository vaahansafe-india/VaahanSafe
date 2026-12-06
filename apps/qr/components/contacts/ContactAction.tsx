import React from "react";
import { VaahanIcon } from "@vaahansafe/icons";

export function ContactAction({
  privateCall,
  allowMessage,
}: {
  privateCall?: boolean;
  allowMessage?: boolean;
}) {
  const title = privateCall
    ? "Send alert for private call"
    : "Send WhatsApp alert";
  const help = privateCall
    ? "After your alert is received, choose this contact and request a callback."
    : allowMessage
      ? "Choose Accident or emergency to notify enabled emergency contacts."
      : "Your alert can reach the vehicle owner.";

  return (
    <div className="grid min-w-0 gap-2 sm:justify-items-start">
      <a href="#report-issue" className="qr-private-call-button">
        <VaahanIcon name={privateCall ? "phone" : "message"} size={18} />
        {title}
        <VaahanIcon name="arrow-right" size={16} />
      </a>
      <p className="text-sm leading-relaxed text-muted-foreground">{help}</p>
    </div>
  );
}
