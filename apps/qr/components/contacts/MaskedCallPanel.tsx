"use client";

import Script from "next/script";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { VaahanIcon } from "@vaahansafe/icons";

export type MaskedCallContact = { reference: string; name: string; relationship: string };

type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset: (id: string) => void;
};
const turnstile = () => (window as { turnstile?: Turnstile }).turnstile;
const safeError = "Private calling is temporarily unavailable. You can still send a WhatsApp alert.";
const uncertain = "We couldn’t confirm the call. If your phone rings, answer it. Please wait before trying again.";

export function MaskedCallPanel({ contacts, publicId, vehicleChoice, siteKey }: {
  contacts: MaskedCallContact[];
  publicId: string;
  vehicleChoice?: string;
  siteKey: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [contactRef, setContactRef] = useState(contacts[0]?.reference ?? "");
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [challenge, setChallenge] = useState("");
  const [outcome, setOutcome] = useState<"accepted" | "unknown" | "">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<string>(undefined);

  useEffect(() => {
    if (!open || !ready || challenge || outcome || !container.current) return;
    const api = turnstile();
    if (!api) return;
    const current = api.render(container.current, {
      sitekey: siteKey,
      action: "masked-call",
      size: "flexible",
      theme: "auto",
      callback: (value: string) => setToken(value),
      "expired-callback": () => setToken(""),
      "error-callback": () => { setToken(""); setError(safeError); },
    });
    widget.current = current;
    return () => { api.remove(current); widget.current = undefined; };
  }, [open, ready, siteKey, challenge, outcome]);

  useEffect(() => {
    if (!challenge || outcome) return;
    document.getElementById(`${id}-code`)?.focus();
  }, [challenge, id, outcome]);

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
          action: challenge ? "call" : "send", publicId, vehicleChoice, contactRef, mobile,
          ...(challenge ? { code, challenge } : { turnstileToken: token }),
        }),
        signal: AbortSignal.timeout(33_000),
      });
      const result = await response.json();
      if (response.ok && typeof result.challenge === "string") setChallenge(result.challenge);
      else if (response.status === 202 && result.accepted === true) setOutcome("accepted");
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
        if (widget.current) turnstile()?.reset(widget.current);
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
    <section id="private-call" className="qr-private-call scroll-mt-24" aria-labelledby={`${id}-title`}>
      <div className="qr-private-call-header">
        <span className="qr-private-call-icon"><VaahanIcon name="phone" size={23} /></span>
        <div>
          <h2 id={`${id}-title`} className="font-serif text-2xl font-semibold leading-tight">Call an emergency contact privately</h2>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted-foreground">
            Both phone numbers stay hidden during the call. The call ends automatically after 3 connected minutes.
          </p>
        </div>
        {!outcome && (
          <button type="button" className="qr-private-call-button" aria-expanded={open}
            aria-controls={`${id}-form`} disabled={busy}
            onClick={() => { if (open) changeDetails(); setOpen(!open); }}>
            {open ? "Close" : "Private call"}
            <VaahanIcon name={open ? "close" : "arrow-right"} size={17} />
          </button>
        )}
      </div>
      {outcome && (
        <div className="qr-private-call-body" role={outcome === "unknown" ? "alert" : "status"}>
          <p className="font-semibold">{outcome === "accepted" ? "Answer the call on your phone" : "Call status is uncertain"}</p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {outcome === "accepted"
              ? "Your phone will ring first from a masked number. Once you answer, we’ll ring the emergency contact."
              : error}
          </p>
          <a href="#report-issue" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">Go to WhatsApp reporting</a>
        </div>
      )}
      <div id={`${id}-form`} hidden={!open || Boolean(outcome)}>
        {open && !outcome && (
          <form className="qr-private-call-body" onSubmit={submit} aria-busy={busy}>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-semibold">
                Emergency contact
                <select className="qr-private-call-field" value={contactRef} disabled={busy || Boolean(challenge)}
                  onChange={(event) => setContactRef(event.target.value)}>
                  {contacts.map((contact) => <option key={contact.reference} value={contact.reference}>{contact.name} · {contact.relationship}</option>)}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm font-semibold">
                Your mobile number
                <span className="qr-private-call-field flex items-center gap-2">
                  <span aria-hidden="true" className="text-muted-foreground">+91</span>
                  <input aria-label="Your 10-digit Indian mobile number" className="min-w-0 flex-1 bg-transparent font-normal outline-none"
                    inputMode="tel" type="tel" autoComplete="tel-national" pattern="[6-9][0-9]{9}"
                    value={mobile} onChange={(event) => setMobile(event.target.value.replace(/\D/g, "").slice(0, 10))}
                    maxLength={10} placeholder="10-digit mobile number" disabled={busy || Boolean(challenge)} required />
                </span>
              </label>
            </div>
            {challenge ? (
              <label className="grid max-w-72 gap-1.5 text-sm font-semibold">
                SMS verification code
                <input id={`${id}-code`} className="qr-private-call-field font-normal" inputMode="numeric" autoComplete="one-time-code"
                  pattern="[0-9]{6}" maxLength={6} disabled={busy} required
                  value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
              </label>
            ) : (
              <>
                <p className="text-sm leading-relaxed text-muted-foreground">We’ll text a one-time code to verify this number. Edesy uses it to ring you first.</p>
                <Script id="qr-turnstile" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
                  strategy="afterInteractive" onReady={() => setReady(true)} onError={() => setError(safeError)} />
                <div ref={container} />
              </>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="qr-private-call-button" disabled={busy || (challenge ? code.length !== 6 : !token || mobile.length !== 10)}>
                {busy ? (challenge ? "Requesting call…" : "Sending code…") : challenge ? "Verify and request call" : "Send verification code"}
              </button>
              {challenge && <button type="button" disabled={busy} className="min-h-11 text-sm font-semibold text-primary underline underline-offset-4" onClick={changeDetails}>Change number or request a new code</button>}
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
