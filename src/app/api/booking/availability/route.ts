import { NextResponse } from "next/server";
import { createBookingSupabaseClient } from "@/lib/supabase/booking-server";

export const dynamic = "force-dynamic";

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isShortId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 100;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_request", 400);
  }

  if (!body || typeof body !== "object") return jsonError("invalid_request", 400);
  const input = body as Record<string, unknown>;
  if (!isDate(input.date) || !isShortId(input.serviceId) || !isShortId(input.barberId)) {
    return jsonError("invalid_request", 400);
  }

  try {
    const supabase = createBookingSupabaseClient();
    const { data, error } = await supabase.rpc("available_booking_slots", {
      p_date: input.date,
      p_service_id: input.serviceId,
      p_barber_id: input.barberId,
    });

    if (error) {
      return jsonError("availability_unavailable", 503);
    }

    return NextResponse.json({ slots: data ?? [] }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return jsonError("availability_unavailable", 503);
  }
}
