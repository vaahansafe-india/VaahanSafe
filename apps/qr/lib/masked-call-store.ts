import "server-only";
import { getSupabaseClient } from "@vaahansafe/database";
import type { SupabaseClient } from "@supabase/supabase-js";

type RequestStatus =
  | "RESERVED"
  | "CODE_SENT"
  | "VERIFYING"
  | "STARTING"
  | "ACCEPTED"
  | "FAILED"
  | "UNKNOWN";
type StatusUpdate = {
  status: RequestStatus;
  updated_at: string;
  provider_call_id?: string;
  provider_otp_request_id?: string | null;
};
type CallerBinding = {
  p_id: string;
  p_contact_ref: string;
  p_caller: string;
  p_target: string;
};

type CallDatabase = {
  public: {
    Tables: {
      qr_masked_call_requests: {
        Row: StatusUpdate & { id: string; attempts: number };
        Insert: Record<string, never>;
        Update: StatusUpdate;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      qr_masked_call_reserve: {
        Args: CallerBinding & { p_ip: string };
        Returns: boolean;
      };
      qr_masked_call_claim_otp: {
        Args: CallerBinding;
        Returns: { attempts: number; provider_otp_request_id: string | null }[];
      };
      qr_masked_call_start: {
        Args: { p_id: string; p_attempt: number; p_target: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export function createMaskedCallStore() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Masked call storage unavailable");
  const db = getSupabaseClient({
    url,
    key,
  }) as unknown as SupabaseClient<CallDatabase>;

  return {
    async reserve(binding: CallerBinding, ipHash: string) {
      const { data, error } = await db
        .rpc("qr_masked_call_reserve", { ...binding, p_ip: ipHash })
        .abortSignal(AbortSignal.timeout(4000));
      if (error) throw new Error("Masked call reservation unavailable");
      return data === true;
    },
    async claim(binding: CallerBinding) {
      const { data, error } = await db
        .rpc("qr_masked_call_claim_otp", binding)
        .abortSignal(AbortSignal.timeout(4000));
      if (error) throw new Error("Masked call verification unavailable");
      return data?.[0];
    },
    async start(id: string, attempt: number, targetHash: string) {
      const { data, error } = await db
        .rpc("qr_masked_call_start", {
          p_id: id,
          p_attempt: attempt,
          p_target: targetHash,
        })
        .abortSignal(AbortSignal.timeout(4000));
      if (error) throw new Error("Masked call authorization unavailable");
      return data === true;
    },
    async update(
      id: string,
      previous: RequestStatus,
      next: RequestStatus,
      options?: {
        attempt?: number;
        providerId?: string;
        otpRequestId?: string | null;
      },
    ) {
      let query = db
        .from("qr_masked_call_requests")
        .update({
          status: next,
          updated_at: new Date().toISOString(),
          provider_call_id: options?.providerId,
          provider_otp_request_id: options?.otpRequestId,
        })
        .eq("id", id)
        .eq("status", previous);
      if (options?.attempt !== undefined)
        query = query.eq("attempts", options.attempt);
      const { data, error } = await query
        .select("id")
        .abortSignal(AbortSignal.timeout(4000))
        .maybeSingle();
      if (error || !data)
        throw new Error("Masked call audit update unavailable");
    },
  };
}
