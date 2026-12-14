import "server-only";

import { createHmac } from "node:crypto";
import { ipAddress } from "@vercel/functions";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

type LimitResult = {
  success: boolean;
  reset: number;
};

type RateLimiters = {
  availability: Ratelimit;
  bookingIp: Ratelimit;
  bookingPhone: Ratelimit;
};

let rateLimiters: RateLimiters | undefined;

function positiveInteger(name: string, fallback: number) {
  const configured = process.env[name];
  if (configured === undefined || configured === "") return fallback;
  if (!/^\d+$/.test(configured)) throw new Error(`Invalid ${name}`);

  const value = Number(configured);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`Invalid ${name}`);
  return value;
}

function getRateLimiters(): RateLimiters {
  if (rateLimiters) return rateLimiters;

  const redis = Redis.fromEnv();
  const createLimiter = (prefix: string, limitName: string, windowName: string, defaults: { limit: number; seconds: number }) => {
    const limit = positiveInteger(limitName, defaults.limit);
    const seconds = positiveInteger(windowName, defaults.seconds);
    return new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(limit, `${seconds} s`),
      prefix,
      analytics: false,
    });
  };

  rateLimiters = {
    availability: createLimiter(
      "continental:booking-availability",
      "BOOKING_AVAILABILITY_LIMIT",
      "BOOKING_AVAILABILITY_WINDOW_SECONDS",
      { limit: 30, seconds: 600 },
    ),
    bookingIp: createLimiter(
      "continental:booking-create-ip",
      "BOOKING_CREATE_IP_LIMIT",
      "BOOKING_CREATE_IP_WINDOW_SECONDS",
      { limit: 5, seconds: 900 },
    ),
    bookingPhone: createLimiter(
      "continental:booking-create-phone",
      "BOOKING_CREATE_PHONE_LIMIT",
      "BOOKING_CREATE_PHONE_WINDOW_SECONDS",
      { limit: 3, seconds: 3600 },
    ),
  };

  return rateLimiters;
}

function getRequestIp(request: Request) {
  const ip = ipAddress(request);
  if (ip) return ip;
  if (process.env.NODE_ENV !== "production") return "development-local";
  throw new Error("Client IP is unavailable");
}

function getHashedIdentifier(value: string) {
  const secret = process.env.BOOKING_RATE_LIMIT_HASH_SECRET;
  if (!secret) throw new Error("Booking rate-limit hash secret is not configured");
  return createHmac("sha256", secret).update(value).digest("hex");
}

async function withinTimeout<T>(promise: Promise<T>, timeoutMs = 2500): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Rate-limit service timed out")), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function getRateLimitIp(request: Request) {
  return getHashedIdentifier(`ip:${getRequestIp(request)}`);
}

export async function limitAvailability(request: Request): Promise<LimitResult> {
  const { availability } = getRateLimiters();
  return withinTimeout(availability.limit(getRateLimitIp(request)));
}

export async function limitBooking(request: Request, normalizedPhone: string) {
  const ipResult = await limitBookingIp(request);
  if (!ipResult.success) return ipResult;

  return limitBookingPhone(normalizedPhone);
}

export async function limitBookingIp(request: Request): Promise<LimitResult> {
  const { bookingIp } = getRateLimiters();
  return withinTimeout(bookingIp.limit(getRateLimitIp(request)));
}

export async function limitBookingPhone(normalizedPhone: string): Promise<LimitResult> {
  const { bookingPhone } = getRateLimiters();
  const phoneIdentifier = getHashedIdentifier(`phone:${normalizedPhone}`);
  return withinTimeout(bookingPhone.limit(phoneIdentifier));
}

export function getRetryAfterSeconds(reset: number) {
  return Math.max(1, Math.ceil((reset - Date.now()) / 1000));
}

export async function verifyBookingTurnstile(token: unknown): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const expectedHostnames = (process.env.TURNSTILE_EXPECTED_HOSTNAMES ?? "")
    .split(",")
    .map((hostname) => hostname.trim().toLowerCase())
    .filter(Boolean);

  if (typeof token !== "string" || token.length === 0 || token.length > 2048
    || !secret || expectedHostnames.length === 0) {
    return false;
  }

  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret, response: token }),
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Turnstile verification service failed");

  const result = await response.json() as {
    success?: boolean;
    hostname?: string;
    action?: string;
  };

  return result.success === true
    && typeof result.hostname === "string"
    && expectedHostnames.includes(result.hostname.toLowerCase())
    && result.action === "booking";
}
