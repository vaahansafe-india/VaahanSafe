"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { VaahanIcon } from "@vaahansafe/icons";
import { getQrTurnstile } from "../../lib/turnstile-client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@vaahansafe/ui/components/dialog";

export type MaskedCallContact = {
  reference: string;
  name: string;
  relationship: string;
};

const safeError =
  "Private calling is temporarily unavailable. Your alert is already queued.";
const uncertain =
  "We couldn’t confirm the call. If your phone rings, answer it. Please wait before trying again.";

export function MaskedCallPanel({
  contacts,
  publicId,
  vehicleChoice,
  siteKey,
  reportTicket,
}: {
  contacts: MaskedCallContact[];
  publicId: string;
  vehicleChoice?: string;
  siteKey: string;
  reportTicket: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [contactRef, setContactRef] = useState(
    contacts.length === 1 ? (contacts[0]?.reference ?? "") : "",
  );
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [challenge, setChallenge] = useState("");
  const [verificationChannel, setVerificationChannel] = useState<
    "WhatsApp" | "SMS"
  >("SMS");
  const [outcome, setOutcome] = useState<"accepted" | "unknown" | "">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const widget = useRef<string>(undefined);

  useEffect(() => {
    if (!open || challenge || outcome || !container) return;
    // The accepted report already loaded Turnstile in this page. Render a new challenge for the call.
    const api = getQrTurnstile();
    if (!api) {
      setError(
        "The security check is unavailable. Please reopen this dialog and try again.",
      );
      return;
    }
    try {
      const current = api.render(container, {
        sitekey: siteKey,
        action: "masked-call",
        size: "flexible",
        theme: "auto",
        callback: (value: string) => {
          setToken(value);
          setError("");
        },
        "expired-callback": () => setToken(""),
        "error-callback": () => {
          setToken("");
          setError(
            "Complete the security check to send your verification code.",
          );
        },
      });
      widget.current = current;
      return () => {
        api.remove(current);
        widget.current = undefined;
      };
    } catch {
      setError(
        "The security check could not start. Please reopen this dialog and try again.",
      );
    }
  }, [open, siteKey, challenge, outcome, container]);

  useEffect(() => {
    if (!open || !challenge || outcome) return;
    document.getElementById(`${id}-code`)?.focus();
  }, [challenge, id, open, outcome]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || (!challenge && !token)) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/masked-calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: challenge ? "call" : "send",
          publicId,
          vehicleChoice,
          contactRef,
          mobile,
          reportTicket,
          ...(challenge ? { code, challenge } : { turnstileToken: token }),
        }),
        signal: AbortSignal.timeout(43_000),
      });
      const result = await response.json();
      if (response.ok && typeof result.challenge === "string") {
        setVerificationChannel(
          result.channel === "WHATSAPP" ? "WhatsApp" : "SMS",
        );
        setChallenge(result.challenge);
      } else if (response.status === 202 && result.accepted === true)
        setOutcome("accepted");
      else if (result.code === "CALL_UNCONFIRMED") {
        setOutcome("unknown");
        setError(result.error || uncertain);
      } else setError(result.error || safeError);
    } catch {
      if (challenge) setOutcome("unknown");
      setError(challenge ? uncertain : safeError);
    } finally {
      if (!challenge) {
        setToken("");
        if (widget.current) getQrTurnstile()?.reset(widget.current);
      }
      setCode("");
      setBusy(false);
      inFlight.current = false;
    }
  }

  function changeDetails() {
    setChallenge("");
    setCode("");
    setError("");
    setToken("");
  }

  return (
    <section
      id="private-call"
      className="qr-private-call scroll-mt-24"
      aria-labelledby={`${id}-title`}
    >
      <div className="qr-private-call-header">
        <span className="qr-private-call-icon">
          <VaahanIcon name="phone" size={23} />
        </span>
        <div>
          <h2
            id={`${id}-title`}
            className="font-serif text-2xl font-semibold leading-tight"
          >
            Call an emergency contact privately
          </h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
            Both phone numbers stay hidden during the call. The call ends
            automatically after 3 connected minutes.
          </p>
        </div>
        <Dialog
          open={open}
          onOpenChange={(next) => {
            if (!next) setToken("");
            setOpen(next);
          }}
        >
          <DialogTrigger asChild>
            <button type="button" className="qr-private-call-button">
              {busy || outcome ? "View call status" : "Call privately"}
              <VaahanIcon name="arrow-right" size={17} />
            </button>
          </DialogTrigger>
          <DialogContent className="qr-safety-dialog overflow-y-auto">
            <DialogTitle className="pr-8">
              {outcome === "accepted"
                ? "Answer the call on your phone"
                : outcome === "unknown"
                  ? "Call status is uncertain"
                  : "Request a private callback"}
            </DialogTitle>
            <DialogDescription>
              {outcome === "accepted" ? (
                "Your phone will ring first from a masked number. Once you answer, we’ll ring the emergency contact."
              ) : outcome === "unknown" ? (
                <span role="alert">{error}</span>
              ) : (
                "Choose an emergency contact and enter your mobile number. The call ends automatically after 3 connected minutes."
              )}
            </DialogDescription>
            {!outcome && (
              <form className="grid gap-4" onSubmit={submit} aria-busy={busy}>
                <label className="grid gap-1.5 text-sm font-semibold">
                  Emergency contact
                  <select
                    className="qr-private-call-field"
                    value={contactRef}
                    disabled={busy || Boolean(challenge)}
                    onChange={(event) => setContactRef(event.target.value)}
                    required
                  >
                    <option value="" disabled>
                      Choose a contact
                    </option>
                    {contacts.map((contact) => (
                      <option key={contact.reference} value={contact.reference}>
                        {contact.name} · {contact.relationship}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1.5 text-sm font-semibold">
                  Your mobile number
                  <span className="qr-private-call-field flex items-center gap-2">
                    <span aria-hidden="true" className="text-muted-foreground">
                      +91
                    </span>
                    <input
                      aria-label="Your 10-digit Indian mobile number"
                      className="min-w-0 flex-1 bg-transparent font-normal outline-none"
                      inputMode="tel"
                      type="tel"
                      autoComplete="tel-national"
                      pattern="[6-9][0-9]{9}"
                      value={mobile}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, "");
                        setMobile(
                          /^91\d{10}$/.test(digits)
                            ? digits.slice(2)
                            : digits.slice(0, 10),
                        );
                      }}
                      placeholder="10-digit mobile number"
                      disabled={busy || Boolean(challenge)}
                      required
                    />
                  </span>
                </label>
                {challenge ? (
                  <label className="grid max-w-72 gap-1.5 text-sm font-semibold">
                    {verificationChannel} verification code
                    <input
                      id={`${id}-code`}
                      className="qr-private-call-field font-normal"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      disabled={busy}
                      required
                      value={code}
                      onChange={(event) =>
                        setCode(
                          event.target.value.replace(/\D/g, "").slice(0, 6),
                        )
                      }
                    />
                  </label>
                ) : (
                  <>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      We’ll send a one-time code to verify this number. Edesy
                      uses it to ring you first.
                    </p>
                    <div ref={setContainer} />
                    {!token && !error && (
                      <p
                        role="status"
                        className="text-sm text-muted-foreground"
                      >
                        Complete the security check to send your code.
                      </p>
                    )}
                  </>
                )}
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    className="qr-private-call-button"
                    disabled={
                      busy ||
                      (challenge
                        ? code.length !== 6
                        : !token || mobile.length !== 10 || !contactRef)
                    }
                  >
                    {busy
                      ? challenge
                        ? "Requesting call…"
                        : "Sending code…"
                      : challenge
                        ? "Verify and request call"
                        : "Send verification code"}
                  </button>
                  {challenge && (
                    <button
                      type="button"
                      disabled={busy}
                      className="min-h-11 text-sm font-semibold text-primary underline underline-offset-4"
                      onClick={changeDetails}
                    >
                      Change number or request a new code
                    </button>
                  )}
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </section>
  );
}
