import { NextResponse } from "next/server";
import { getRetryAfterSeconds, limitAvailability } from "@/lib/booking/protection";
import { readJsonBody } from "@/lib/booking/request-body";
import { getAvailableBookingSlots } from "@/lib/supabase/booking-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function jsonError(message: string, status: number, retryAfter?: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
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
  try {
    const limit = await limitAvailability(request);
    if (!limit.success) return jsonError("rate_limited", 429, getRetryAfterSeconds(limit.reset));
  } catch {
    return jsonError("availability_unavailable", 503);
  }

  const parsed = await readJsonBody(request, 4 * 1024);
  if (!parsed.ok) {
    return parsed.reason === "too_large"
      ? jsonError("payload_too_large", 413)
      : jsonError("invalid_request", 400);
  }

  const body = parsed.value;
  if (!body || typeof body !== "object") return jsonError("invalid_request", 400);

  const input = body as Record<string, unknown>;
  if (!isDate(input.date) || !isShortId(input.serviceId) || !isShortId(input.barberId)) {
    return jsonError("invalid_request", 400);
  }

  try {
    const slots = await getAvailableBookingSlots({
      date: input.date,
      serviceId: input.serviceId,
      barberId: input.barberId,
    });

    return NextResponse.json({ slots }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return jsonError("availability_unavailable", 503);
  }
}
