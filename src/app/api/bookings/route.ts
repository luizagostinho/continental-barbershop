import { NextResponse } from "next/server";
import { getRetryAfterSeconds, limitBookingIp, limitBookingPhone, verifyBookingTurnstile } from "@/lib/booking/protection";
import { readJsonBody } from "@/lib/booking/request-body";
import { BookingDatabaseError, createBarberBooking } from "@/lib/supabase/booking-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type BookingInput = {
  clientName: string;
  clientPhone: string;
  serviceId: string;
  barberId: string;
  date: string;
  startTime: string;
  turnstileToken: string;
};

function jsonError(error: string, status: number, retryAfter?: number) {
  return NextResponse.json({ error }, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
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
    && input.clientName.length <= 100
    && input.clientName.trim().length >= 2
    && input.clientName.trim().length <= 100
    && typeof input.clientPhone === "string"
    && input.clientPhone.length <= 32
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
    && Number(input.startTime.slice(3, 5)) <= 59
    && typeof input.turnstileToken === "string"
    && input.turnstileToken.length > 0
    && input.turnstileToken.length <= 2048;
}

export async function POST(request: Request) {
  try {
    const limit = await limitBookingIp(request);
    if (!limit.success) return jsonError("rate_limited", 429, getRetryAfterSeconds(limit.reset));
  } catch {
    return jsonError("protection_unavailable", 503);
  }

  const parsed = await readJsonBody(request, 8 * 1024);
  if (!parsed.ok) {
    return parsed.reason === "too_large"
      ? jsonError("payload_too_large", 413)
      : jsonError("invalid_request", 400);
  }

  const body = parsed.value;
  if (!isValidBookingInput(body)) return jsonError("invalid_request", 400);

  const normalizedPhone = body.clientPhone.replace(/\D/g, "");
  try {
    const limit = await limitBookingPhone(normalizedPhone);
    if (!limit.success) return jsonError("rate_limited", 429, getRetryAfterSeconds(limit.reset));
  } catch {
    return jsonError("protection_unavailable", 503);
  }

  let captchaValid: boolean;
  try {
    captchaValid = await verifyBookingTurnstile(body.turnstileToken);
  } catch {
    return jsonError("protection_unavailable", 503);
  }
  if (!captchaValid) return jsonError("captcha_invalid", 400);

  try {
    const bookingId = await createBarberBooking({
      clientName: body.clientName.trim(),
      clientPhone: body.clientPhone,
      serviceId: body.serviceId,
      barberId: body.barberId,
      date: body.date,
      startTime: body.startTime,
    });

    if (!bookingId) return jsonError("booking_unavailable", 503);

    return NextResponse.json({ bookingId }, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof BookingDatabaseError) {
      const status = error.safeCode === "slot_unavailable" ? 409
        : error.safeCode === "booking_unavailable" ? 503 : 400;
      return jsonError(error.safeCode, status);
    }
    return jsonError("booking_unavailable", 503);
  }
}
