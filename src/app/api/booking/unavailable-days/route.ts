import { NextResponse } from "next/server";
import { getRetryAfterSeconds, limitAvailability } from "@/lib/booking/protection";
import { readJsonBody } from "@/lib/booking/request-body";
import { getPublicBarberBlockedDates, PublicBlockedDatesError } from "@/lib/supabase/booking-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function errorResponse(error: string, status: number, retryAfter?: number) {
  return NextResponse.json({ error }, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
    },
  });
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function localDateOffset(days: number) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const date = new Date(`${today}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function POST(request: Request) {
  try {
    const limit = await limitAvailability(request);
    if (!limit.success) {
      return errorResponse("rate_limited", 429, getRetryAfterSeconds(limit.reset));
    }
  } catch {
    return errorResponse("rate_limit_unavailable", 503);
  }

  const parsed = await readJsonBody(request, 2 * 1024);
  if (!parsed.ok) {
    return parsed.reason === "too_large"
      ? errorResponse("payload_too_large", 413)
      : errorResponse("invalid_request", 400);
  }

  if (!parsed.value || typeof parsed.value !== "object") {
    return errorResponse("invalid_request", 400);
  }

  const input = parsed.value as Record<string, unknown>;
  if (typeof input.barberId !== "string" || input.barberId.length < 1 || input.barberId.length > 100
    || !isDate(input.fromDate) || !isDate(input.toDate)) {
    return errorResponse("invalid_request", 400);
  }

  const today = localDateOffset(0);
  const lastBookableDate = localDateOffset(60);
  const rangeDays = (Date.parse(`${input.toDate}T00:00:00.000Z`)
    - Date.parse(`${input.fromDate}T00:00:00.000Z`)) / 86_400_000;
  if (input.fromDate < today || input.toDate > lastBookableDate
    || input.toDate < input.fromDate || rangeDays > 62) {
    return errorResponse("invalid_request", 400);
  }

  try {
    const blockedDates = await getPublicBarberBlockedDates({
      barberId: input.barberId,
      fromDate: input.fromDate,
      toDate: input.toDate,
    });
    return NextResponse.json({ blockedDates }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(
      error instanceof PublicBlockedDatesError
        ? `blocked_dates_${error.safeCode}`
        : "availability_unavailable",
      503,
    );
  }
}
