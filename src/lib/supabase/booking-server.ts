import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./env";

type BookingSqlErrorCode =
  | "slot_unavailable"
  | "invalid_phone"
  | "invalid_name"
  | "service_unavailable"
  | "booking_unavailable";

export class BookingDatabaseError extends Error {
  constructor(readonly safeCode: BookingSqlErrorCode) {
    super(safeCode);
    this.name = "BookingDatabaseError";
  }
}

type SupabaseRpcError = {
  code?: string;
  message?: string;
};

/**
 * Server-side Supabase client for the public booking gateway.
 *
 * This intentionally uses the publishable key and the existing anon RPC
 * grants. It does not elevate privileges or replace the database's booking
 * validation and conflict checks. Keep this module server-only.
 */
function createBookingSupabaseClient() {
  const { url, key } = getSupabaseEnv();

  return createSupabaseClient(url, key, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
}

function classifyBookingError(error: SupabaseRpcError): BookingDatabaseError {
  const message = typeof error.message === "string" ? error.message : "";

  if (error.code === "23P01" || message.includes("SLOT_TAKEN")
    || message.includes("SLOT_UNAVAILABLE")
    || message.includes("SLOT_RESERVED_FOR_FIXED_CLIENT")) {
    return new BookingDatabaseError("slot_unavailable");
  }
  if (message.includes("INVALID_PHONE")) return new BookingDatabaseError("invalid_phone");
  if (message.includes("INVALID_NAME")) return new BookingDatabaseError("invalid_name");
  if (message.includes("SERVICE_UNAVAILABLE")) return new BookingDatabaseError("service_unavailable");
  return new BookingDatabaseError("booking_unavailable");
}

export async function createBarberBooking(input: {
  clientName: string;
  clientPhone: string;
  serviceId: string;
  barberId: string;
  date: string;
  startTime: string;
}) {
  const supabase = createBookingSupabaseClient();
  const { data, error } = await supabase.rpc("create_barber_booking", {
    p_client_name: input.clientName,
    p_client_phone: input.clientPhone,
    p_service_id: input.serviceId,
    p_barber_id: input.barberId,
    p_date: input.date,
    p_start_time: `${input.startTime}:00`,
  });

  if (error) throw classifyBookingError(error);
  return data as string | null;
}

export async function getAvailableBookingSlots(input: {
  date: string;
  serviceId: string;
  barberId: string;
}) {
  const supabase = createBookingSupabaseClient();
  const { data, error } = await supabase.rpc("available_booking_slots", {
    p_date: input.date,
    p_service_id: input.serviceId,
    p_barber_id: input.barberId,
  });

  if (error) throw classifyBookingError(error);
  return data ?? [];
}
