"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { VaahanIcon } from "@vaahansafe/icons";
import { getQrTurnstile } from "../../lib/turnstile-client";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@vaahansafe/ui/components/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@vaahansafe/ui/components/select";

export type MaskedCallContact = {
  reference: string;
  name: string;
  relationship: string;
};

const sendError = "We couldn’t send a code. Try again in a minute.";
const callError = "Private calling is unavailable right now.";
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
  const dialogHeading = useRef<HTMLHeadingElement>(null);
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
        size: container.clientWidth < 300 ? "compact" : "flexible",
        theme: "auto",
        callback: (value: string) => {
          setToken(value);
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
    if (!open) return;
    if (outcome) dialogHeading.current?.focus();
    else if (challenge) document.getElementById(`${id}-code`)?.focus();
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
      } else setError(result.error || (challenge ? callError : sendError));
    } catch {
      if (challenge) setOutcome("unknown");
      setError(challenge ? uncertain : sendError);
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

  const selected = contacts.find((contact) => contact.reference === contactRef);
  const stepLabel = challenge
    ? "2 of 2 · Verify number"
    : "1 of 2 · Your number";

  return (
    <section
      id="private-call"
      className="qr-callback-card scroll-mt-24"
      aria-labelledby={`${id}-title`}
    >
      <span className="qr-choice-icon" aria-hidden="true">
        <VaahanIcon name="phone" size={21} />
      </span>
      <div className="min-w-0 space-y-1">
        <h3 id={`${id}-title`} className="text-base font-semibold">
          Private callback
        </h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          We ring you first. Both numbers stay private.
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
          <button
            type="button"
            className="qr-action qr-action-primary qr-callback-trigger"
          >
            {busy || outcome
              ? "Call status"
              : challenge
                ? "Enter code"
                : "Call privately"}
            <VaahanIcon name="arrow-right" size={17} />
          </button>
        </DialogTrigger>
        <DialogContent className="qr-safety-dialog qr-callback-dialog">
          <div className="qr-callback-dialog-header">
            <span className="qr-choice-icon" aria-hidden="true">
              <VaahanIcon
                name={
                  outcome === "accepted"
                    ? "phone"
                    : outcome === "unknown"
                      ? "info"
                      : "shield-check"
                }
                size={22}
              />
            </span>
            <div className="min-w-0 space-y-1">
              {!outcome && (
                <p className="text-xs font-semibold text-muted-foreground">
                  {stepLabel}
                </p>
              )}
              <DialogTitle
                ref={dialogHeading}
                tabIndex={-1}
                className="font-serif text-3xl font-semibold outline-none"
              >
                {outcome === "accepted"
                  ? "Answer your phone"
                  : outcome === "unknown"
                    ? "Check for a call"
                    : challenge
                      ? "Enter your code"
                      : "Private callback"}
              </DialogTitle>
            </div>
          </div>
          <DialogDescription className="leading-relaxed">
            {outcome === "accepted" ? (
              "Answer the incoming call from the masked number. We’ll ring your contact once you pick up."
            ) : outcome === "unknown" ? (
              <span role="alert">{error || uncertain}</span>
            ) : challenge ? (
              `We sent a ${verificationChannel} code to +91 ••••••${mobile.slice(-4)}.`
            ) : (
              "Choose who we should connect you to and verify your mobile number."
            )}
          </DialogDescription>
          {outcome ? (
            <>
              {outcome === "accepted" && selected && (
                <ol className="qr-call-sequence" aria-label="What happens next">
                  <li>
                    <VaahanIcon name="phone" size={19} />{" "}
                    <span>Your phone rings</span>
                  </li>
                  <li>
                    <VaahanIcon name="users" size={19} />{" "}
                    <span>
                      We connect you to <strong>{selected.name}</strong>
                    </span>
                  </li>
                </ol>
              )}
              <DialogClose asChild>
                <button
                  type="button"
                  className="qr-action qr-action-secondary w-full"
                >
                  Done
                </button>
              </DialogClose>
            </>
          ) : (
            <form
              className="grid min-w-0 gap-4"
              onSubmit={submit}
              aria-busy={busy}
            >
              {challenge ? (
                <>
                  {selected && (
                    <p className="qr-call-to">
                      <VaahanIcon name="phone" size={18} className="shrink-0" />
                      <span>
                        Calling <strong>{selected.name}</strong>
                      </span>
                    </p>
                  )}
                  <label className="qr-callback-label">
                    Verification code
                    <input
                      id={`${id}-code`}
                      className="qr-form-field qr-otp-input"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      placeholder="6-digit code"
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
                </>
              ) : (
                <>
                  <div className="qr-callback-label">
                    <label htmlFor={`${id}-contact`}>Emergency contact</label>
                    <Select
                      value={contactRef}
                      onValueChange={setContactRef}
                      disabled={busy}
                      required
                    >
                      <SelectTrigger
                        id={`${id}-contact`}
                        className="qr-form-field qr-contact-select"
                      >
                        <SelectValue placeholder="Choose a contact" />
                      </SelectTrigger>
                      <SelectContent
                        className="qr-contact-options"
                        position="popper"
                        align="start"
                        sideOffset={5}
                      >
                        {contacts.map(({ reference, name, relationship }) => (
                          <SelectItem
                            key={reference}
                            value={reference}
                            textValue={name}
                            className="qr-contact-option"
                          >
                            <span className="qr-contact-option-label">
                              <span className="font-semibold">{name}</span>
                              <span className="capitalize text-muted-foreground">
                                {relationship}
                              </span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <label className="qr-callback-label">
                    Your mobile number
                    <span className="qr-form-field qr-phone-field">
                      <span
                        aria-hidden="true"
                        className="text-muted-foreground"
                      >
                        +91
                      </span>
                      <input
                        aria-label="Your 10-digit Indian mobile number"
                        inputMode="tel"
                        type="tel"
                        autoComplete="tel-national"
                        pattern="[6-9][0-9]{9}"
                        placeholder="10-digit number"
                        value={mobile}
                        onChange={(event) => {
                          const digits = event.target.value.replace(/\D/g, "");
                          setMobile(
                            /^91\d{10}$/.test(digits)
                              ? digits.slice(2)
                              : digits.slice(0, 10),
                          );
                        }}
                        disabled={busy}
                        required
                      />
                    </span>
                  </label>
                  <div className="min-w-0 space-y-2">
                    <p
                      className="flex items-center gap-2 text-xs text-muted-foreground"
                      role="status"
                    >
                      <VaahanIcon
                        name={token ? "shield-check" : "shield"}
                        size={16}
                      />
                      {token
                        ? "Security check complete"
                        : "Complete the security check"}
                    </p>
                    <div ref={setContainer} />
                  </div>
                </>
              )}
              {error && (
                <p role="alert" className="qr-form-error">
                  {error}
                </p>
              )}
              <button
                type="submit"
                className="qr-action qr-action-primary"
                disabled={
                  busy ||
                  (challenge
                    ? code.length !== 6
                    : !token || !/^[6-9]\d{9}$/.test(mobile) || !selected)
                }
              >
                <VaahanIcon
                  name={busy ? "loading" : challenge ? "phone" : "arrow-right"}
                  size={18}
                  className={
                    busy ? "animate-spin motion-reduce:animate-none" : undefined
                  }
                />
                {busy
                  ? challenge
                    ? "Requesting…"
                    : "Sending…"
                  : challenge
                    ? "Verify & call"
                    : "Send code"}
              </button>
              {challenge && (
                <button
                  type="button"
                  disabled={busy}
                  className="qr-inline-action justify-self-center"
                  onClick={changeDetails}
                >
                  Start over
                </button>
              )}
            </form>
          )}
          <div className="qr-call-limit">
            <VaahanIcon name="clock" size={16} />
            Calls end after 3 connected minutes
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
