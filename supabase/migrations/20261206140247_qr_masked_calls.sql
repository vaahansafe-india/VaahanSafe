BEGIN;

-- These anonymous, short-lived rows retain only keyed identifiers, never phone numbers or OTPs.
CREATE TABLE public.qr_masked_call_requests (
  id uuid PRIMARY KEY,
  contact_ref text NOT NULL CHECK (contact_ref ~ '^[0-9a-f]{64}$'),
  caller_hash text NOT NULL CHECK (caller_hash ~ '^[0-9a-f]{64}$'),
  target_hash text NOT NULL CHECK (target_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text NOT NULL CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('RESERVED','CODE_SENT','VERIFYING','STARTING','ACCEPTED','FAILED','UNKNOWN')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  provider_call_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_at timestamptz
);
CREATE INDEX qr_masked_call_caller_time ON public.qr_masked_call_requests (caller_hash, created_at);
CREATE INDEX qr_masked_call_ip_time ON public.qr_masked_call_requests (ip_hash, created_at);
CREATE INDEX qr_masked_call_created_at ON public.qr_masked_call_requests (created_at);
CREATE INDEX qr_masked_call_target_time ON public.qr_masked_call_requests (target_hash, started_at) WHERE started_at IS NOT NULL;
CREATE INDEX qr_masked_call_global_time ON public.qr_masked_call_requests (started_at) WHERE started_at IS NOT NULL;

ALTER TABLE public.qr_masked_call_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.qr_masked_call_requests FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.qr_masked_call_requests TO service_role;

CREATE FUNCTION public.qr_masked_call_reserve(
  p_id uuid, p_contact_ref text, p_caller text, p_target text, p_ip text
)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE ts timestamptz;
BEGIN
  -- Serialize admission across Vercel instances for the shared global SMS quota.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qr-masked-call:sms', 0));
  ts := clock_timestamp();
  IF EXISTS (SELECT 1 FROM public.qr_masked_call_requests WHERE caller_hash = p_caller AND created_at > ts - interval '1 minute')
    OR (SELECT count(*) FROM public.qr_masked_call_requests WHERE caller_hash = p_caller AND created_at > ts - interval '1 hour') >= 3
    OR (SELECT count(*) FROM public.qr_masked_call_requests WHERE ip_hash = p_ip AND created_at > ts - interval '10 minutes') >= 10
    OR (SELECT count(*) FROM public.qr_masked_call_requests WHERE created_at > ts - interval '1 minute') >= 60
  THEN RETURN false; END IF;

  INSERT INTO public.qr_masked_call_requests (id, contact_ref, caller_hash, target_hash, ip_hash, status, created_at, updated_at)
  VALUES (p_id, p_contact_ref, p_caller, p_target, p_ip, 'RESERVED', ts, ts);
  RETURN true;
END;
$$;

CREATE FUNCTION public.qr_masked_call_claim(
  p_id uuid, p_contact_ref text, p_caller text, p_target text
)
RETURNS integer LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.qr_masked_call_requests
    SET status = 'VERIFYING', attempts = attempts + 1, updated_at = clock_timestamp()
  WHERE id = p_id AND contact_ref = p_contact_ref AND caller_hash = p_caller AND target_hash = p_target
    AND created_at > clock_timestamp() - interval '5 minutes' AND attempts < 3
    AND (status = 'CODE_SENT' OR (status = 'VERIFYING' AND updated_at < clock_timestamp() - interval '30 seconds'))
  RETURNING attempts;
$$;

CREATE FUNCTION public.qr_masked_call_start(p_id uuid, p_attempt integer, p_target text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE ts timestamptz;
BEGIN
  -- Hold the lock only during the database decision. Edesy is called after commit.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('qr-masked-call:bridge', 0));
  ts := clock_timestamp();
  IF EXISTS (SELECT 1 FROM public.qr_masked_call_requests WHERE target_hash = p_target AND started_at > ts - interval '4 minutes')
    OR (SELECT count(*) FROM public.qr_masked_call_requests WHERE target_hash = p_target AND started_at > ts - interval '1 hour') >= 8
    OR (SELECT count(*) FROM public.qr_masked_call_requests WHERE started_at > ts - interval '1 minute') >= 45
  THEN RETURN false; END IF;

  UPDATE public.qr_masked_call_requests
    SET status = 'STARTING', started_at = ts, updated_at = ts
  WHERE id = p_id AND status = 'VERIFYING' AND attempts = p_attempt AND target_hash = p_target
    AND created_at > ts - interval '5 minutes';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.qr_masked_call_reserve(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qr_masked_call_claim(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qr_masked_call_start(uuid,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.qr_masked_call_reserve(uuid,text,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.qr_masked_call_claim(uuid,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.qr_masked_call_start(uuid,integer,text) TO service_role;

DO $retention$
BEGIN
  PERFORM cron.schedule('qr-masked-call-retention', '15 * * * *', $job$
    DELETE FROM public.qr_masked_call_requests WHERE id IN (
      SELECT id FROM public.qr_masked_call_requests
        WHERE created_at < statement_timestamp() - interval '7 days'
        ORDER BY created_at
        LIMIT 5000
    );
  $job$);
END;
$retention$;
NOTIFY pgrst, 'reload schema';

COMMIT;
