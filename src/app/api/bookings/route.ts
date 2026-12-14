import { NextResponse } from "next/server";
import { createBookingSupabaseClient } from "@/lib/supabase/booking-server";

export const dynamic = "force-dynamic";

type BookingInput = {
  clientName: string;
  clientPhone: string;
  serviceId: string;
  barberId: string;
  date: string;
  startTime: string;
};

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isValidBookingInput(value: unknown): value is BookingInput {
  if (!value || typeof value !== "object") return false;
  const input = value as Record<string, unknown>;
  return typeof input.clientName === "string"
    && input.clientName.trim().length >= 2
    && input.clientName.trim().length <= 100
    && typeof input.clientPhone === "string"
    && input.clientPhone.replace(/\D/g, "").length >= 10
    && input.clientPhone.replace(/\D/g, "").length <= 13
    && typeof input.serviceId === "string"
    && input.serviceId.length > 0
    && input.serviceId.length <= 100
    && typeof input.barberId === "string"
    && input.barberId.length > 0
    && input.barberId.length <= 100
    && typeof input.date === "string"
    && isDate(input.date)
    && typeof input.startTime === "string"
    && /^\d{2}:\d{2}$/.test(input.startTime)
    && Number(input.startTime.slice(0, 2)) <= 23
    && Number(input.startTime.slice(3, 5)) <= 59;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_request", 400);
  }

  if (!isValidBookingInput(body)) return jsonError("invalid_request", 400);

  try {
    const supabase = createBookingSupabaseClient();
    const { data, error } = await supabase.rpc("create_barber_booking", {
      p_client_name: body.clientName.trim(),
      p_client_phone: body.clientPhone,
      p_service_id: body.serviceId,
      p_barber_id: body.barberId,
      p_date: body.date,
      p_start_time: `${body.startTime}:00`,
    });

    if (error) {
      if (error.code === "23P01" || error.message.includes("SLOT_TAKEN")
        || error.message.includes("SLOT_UNAVAILABLE")
        || error.message.includes("SLOT_RESERVED_FOR_FIXED_CLIENT")) {
        return jsonError("slot_unavailable", 409);
      }
      if (error.message.includes("INVALID_PHONE")) return jsonError("invalid_phone", 400);
      if (error.message.includes("INVALID_NAME")) return jsonError("invalid_name", 400);
      if (error.message.includes("SERVICE_UNAVAILABLE")) return jsonError("service_unavailable", 400);
      return jsonError("booking_unavailable", 503);
    }

    return NextResponse.json({ bookingId: data }, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return jsonError("booking_unavailable", 503);
  }
}
