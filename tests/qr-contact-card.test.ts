import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrimarySafetyContact } from "../apps/qr/components/contacts/PrimarySafetyContact";
import { SecondarySafetyContact } from "../apps/qr/components/contacts/SecondarySafetyContact";

const contact = {
  name: "Test contact",
  relationship: "Sibling",
  allowMessage: true,
  phone: "+919999999998",
};

describe("public emergency contact cards", () => {
  it("routes eligible callbacks through the alert and keeps the number private", () => {
    const html = renderToStaticMarkup(
      createElement(PrimarySafetyContact, { contact, privateCall: true }),
    );
    expect(html).toContain('href="#report-issue"');
    expect(html).toContain("Private callback available after the alert.");
    expect(html).not.toContain("Call privately");
    expect(html).not.toContain(contact.phone);
    expect(html).not.toContain("Copy number");
  });

  it("keeps the WhatsApp relay available during a callback outage without a direct dial link", () => {
    const html = renderToStaticMarkup(
      createElement(SecondarySafetyContact, { contact }),
    );
    expect(html).toContain("Send alert");
    expect(html).not.toContain("wa.me");
    expect(html).not.toContain("tel:");
    expect(html).not.toContain(contact.phone);
  });
});
