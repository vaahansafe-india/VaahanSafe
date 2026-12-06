BEGIN;

ALTER TABLE public.qr_masked_call_requests ADD COLUMN provider_otp_request_id text
  CHECK (provider_otp_request_id IS NULL OR (
    char_length(provider_otp_request_id) BETWEEN 8 AND 256 AND
    provider_otp_request_id ~ '^[a-zA-Z0-9_-]+$'
  ));

-- Keep the existing claim RPC for deployments still draining during the Vercel cutover.
-- The new claim returns the provider's opaque WhatsApp reference only to service_role.
CREATE FUNCTION public.qr_masked_call_claim_otp(
  p_id uuid, p_contact_ref text, p_caller text, p_target text
)
RETURNS TABLE (attempts integer, provider_otp_request_id text)
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.qr_masked_call_requests AS challenge
    SET status = 'VERIFYING',
      attempts = challenge.attempts + 1,
      updated_at = clock_timestamp()
  WHERE challenge.id = p_id AND challenge.contact_ref = p_contact_ref
    AND challenge.caller_hash = p_caller AND challenge.target_hash = p_target
    AND challenge.created_at > clock_timestamp() - interval '5 minutes' AND challenge.attempts < 3
    AND (challenge.status = 'CODE_SENT' OR (challenge.status = 'VERIFYING'
      AND challenge.updated_at < clock_timestamp() - interval '30 seconds'))
  RETURNING challenge.attempts, challenge.provider_otp_request_id;
$$;

REVOKE ALL ON FUNCTION public.qr_masked_call_claim_otp(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qr_masked_call_claim_otp(uuid,text,text,text) TO service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
