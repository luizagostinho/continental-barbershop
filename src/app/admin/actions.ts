"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/supabase/admin";

const bookingStatuses = ["pending", "confirmed", "cancelled", "completed"] as const;

export async function signOutAdmin() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

export async function updateBookingStatus(formData: FormData) {
  const bookingId = String(formData.get("bookingId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(bookingId) || !bookingStatuses.includes(status as typeof bookingStatuses[number])) {
    redirect("/admin?notice=invalid");
  }

  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("bookings").update({ status }).eq("id", bookingId);
  if (error) redirect("/admin?notice=save-error");

  revalidatePath("/admin");
  revalidatePath("/admin/clientes");
  revalidatePath("/admin/historico");
}

export async function rescheduleBooking(formData: FormData) {
  const bookingId = String(formData.get("bookingId") ?? "");
  const date = String(formData.get("date") ?? "");
  const time = String(formData.get("time") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(bookingId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    redirect("/admin?notice=invalid");
  }

  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_reschedule_booking", {
    p_booking_id: bookingId,
    p_date: date,
    p_start_time: `${time}:00`,
  });
  if (error) {
    const notice = error.message.includes("BARBER_DAY_BLOCKED") ? "day-blocked"
      : error.message.includes("SLOT_TAKEN") || error.message.includes("SLOT_UNAVAILABLE") ? "slot-taken" : "save-error";
    redirect(`/admin?notice=${notice}`);
  }

  revalidatePath("/admin");
  revalidatePath("/admin/historico");
}

const dayBlockReasons = ["day_off", "vacation", "holiday", "personal_commitment", "other"] as const;
type DayBlockReason = typeof dayBlockReasons[number];
type DayBlockConflict = {
  date: string;
  time: string;
  clientName: string;
  serviceName: string;
  status: "pending" | "confirmed";
};

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function sanitizeDatabaseDiagnostic(value: unknown) {
  if (typeof value !== "string" || value.length === 0) return undefined;

  return value.slice(0, 1_000)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted-email]")
    .replace(/\b(?:\+?\d[\d\s().-]{8,}\d)\b/g, "[redacted-phone]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[redacted-id]")
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sbp|sb_publishable|sb_secret)_[A-Za-z0-9_-]+\b/g, "[redacted-key]")
    .replace(/\b(password|token|secret|authorization|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1[redacted]@");
}

function isMissingBarberDayBlocksTable(error: {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}) {
  if (error.code !== "42P01") return false;
  return [error.message, error.details, error.hint]
    .some((value) => typeof value === "string" && /\bbarber_day_blocks\b/i.test(value));
}

export async function listAdminBarberDayBlocks(month: string, barberId: string) {
  const monthParts = /^(\d{4})-(\d{2})$/.exec(month);
  if (!monthParts || Number(monthParts[1]) < 1900 || Number(monthParts[1]) > 9998
    || Number(monthParts[2]) < 1 || Number(monthParts[2]) > 12
    || !/^[a-zA-Z0-9_-]{1,100}$/.test(barberId)) {
    return { ok: false as const, blocks: [], reason: "invalid_request" as const };
  }

  const { supabase } = await requireAdmin();
  const monthStart = `${month}-01`;
  const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
    .toISOString().slice(0, 10);
  const { data, error } = await supabase.from("barber_day_blocks")
    .select("id,barber_id,blocked_date,reason,created_at")
    .eq("barber_id", barberId)
    .gte("blocked_date", monthStart)
    .lte("blocked_date", monthEnd)
    .order("blocked_date");

  if (error) {
    const reason = error.code === "42501"
      ? "permission_denied" as const
      : isMissingBarberDayBlocksTable(error)
        ? "migration_missing" as const
        : "unavailable" as const;

    console.error("Admin blocked-day list failed", {
      operation: "listAdminBarberDayBlocks: select public.barber_day_blocks",
      code: error.code ?? "unknown",
      message: sanitizeDatabaseDiagnostic(error.message),
      details: sanitizeDatabaseDiagnostic(error.details),
      hint: sanitizeDatabaseDiagnostic(error.hint),
    });
    return { ok: false as const, blocks: [], reason };
  }
  return { ok: true as const, blocks: data ?? [] };
}

export async function createAdminBarberDayBlocks(input: {
  barberId: string;
  dates: string[];
  reason: string | null;
}) {
  const barberId = typeof input?.barberId === "string" ? input.barberId : "";
  const dates = Array.isArray(input?.dates) ? input.dates : [];
  const reason = input?.reason ?? null;
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(barberId)
    || dates.length < 1 || dates.length > 31
    || dates.some((date) => typeof date !== "string" || !isIsoDate(date))
    || new Set(dates).size !== dates.length
    || (reason !== null && !dayBlockReasons.includes(reason as DayBlockReason))) {
    return { ok: false as const, kind: "invalid" as const };
  }

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  if (dates.some((date) => date < today)) return { ok: false as const, kind: "invalid" as const };

  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("admin_create_barber_day_blocks", {
    p_barber_id: barberId,
    p_blocked_dates: dates,
    p_reason: reason,
  });
  if (error) {
    return {
      ok: false as const,
      kind: error.message.includes("BARBER_UNAVAILABLE") ? "barber_unavailable" as const : "save_error" as const,
    };
  }

  const result = data as { created?: boolean; insertedCount?: number; conflicts?: DayBlockConflict[] } | null;
  if (!result?.created) {
    return { ok: false as const, kind: "bookings_exist" as const, conflicts: result?.conflicts ?? [] };
  }

  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/admin/horarios");
  return { ok: true as const, insertedCount: result.insertedCount ?? 0 };
}

export async function removeAdminBarberDayBlock(blockId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(blockId)) return { ok: false as const };

  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("admin_remove_barber_day_block", {
    p_block_id: blockId,
  });
  if (error || data !== true) return { ok: false as const };

  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/admin/horarios");
  return { ok: true as const };
}

export async function updateClient(formData: FormData) {
  const clientId = String(formData.get("clientId") ?? "");
  const fullName = String(formData.get("fullName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").replace(/\D/g, "");
  if (!/^[0-9a-f-]{36}$/i.test(clientId) || fullName.length < 2 || fullName.length > 100 || phone.length < 10 || phone.length > 13) {
    redirect("/admin/clientes?notice=invalid");
  }

  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("clients").update({ full_name: fullName, phone }).eq("id", clientId);
  if (error) redirect(`/admin/clientes?notice=${error.code === "23505" ? "phone-exists" : "save-error"}`);
  revalidatePath("/admin/clientes");
  revalidatePath("/admin");
}

export async function updateBusinessHours(formData: FormData) {
  const hours = Array.from({ length: 7 }, (_, weekday) => {
    const opensAt = String(formData.get(`opensAt-${weekday}`) ?? "");
    const closesAt = String(formData.get(`closesAt-${weekday}`) ?? "");
    return {
      weekday,
      is_open: formData.get(`isOpen-${weekday}`) === "on",
      opens_at: /^\d{2}:\d{2}$/.test(opensAt) ? `${opensAt}:00` : "",
      closes_at: /^\d{2}:\d{2}$/.test(closesAt) ? `${closesAt}:00` : "",
    };
  });
  if (hours.some((day) => !day.opens_at || !day.closes_at || day.closes_at <= day.opens_at)) {
    redirect("/admin/horarios?notice=invalid-hours");
  }

  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_update_business_hours", { p_hours: hours });
  if (error) {
    const notice = error.message.includes("HOURS_CONFLICTS") ? "hours-conflict" : "save-error";
    redirect(`/admin/horarios?notice=${notice}`);
  }
  revalidatePath("/");
  revalidatePath("/admin/horarios");
  redirect("/admin/horarios?notice=saved");
}

export async function createFixedAppointment(formData: FormData) {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").replace(/\D/g, "");
  const serviceId = String(formData.get("serviceId") ?? "");
  const barberId = String(formData.get("barberId") ?? "");
  const weekday = Number(formData.get("weekday"));
  const startTime = String(formData.get("startTime") ?? "");
  if (fullName.length < 2 || fullName.length > 100 || phone.length < 10 || phone.length > 13
    || !serviceId || !barberId || !Number.isInteger(weekday) || weekday < 0 || weekday > 6
    || !/^\d{2}:\d{2}$/.test(startTime)) {
    redirect("/admin/horarios?notice=invalid-fixed");
  }

  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_create_fixed_appointment", {
    p_client_name: fullName,
    p_client_phone: phone,
    p_service_id: serviceId,
    p_barber_id: barberId,
    p_weekday: weekday,
    p_start_time: `${startTime}:00`,
  });
  if (error) {
    const notice = error.message.includes("FIXED_OUTSIDE_BUSINESS_HOURS") ? "outside-hours"
      : error.message.includes("FIXED_") ? "fixed-conflict" : "save-error";
    redirect(`/admin/horarios?notice=${notice}`);
  }
  revalidatePath("/admin/horarios");
  revalidatePath("/admin/clientes");
  redirect("/admin/horarios?notice=fixed-saved");
}

export async function setFixedAppointmentActive(formData: FormData) {
  const fixedId = String(formData.get("fixedId") ?? "");
  const active = String(formData.get("active") ?? "") === "true";
  if (!/^[0-9a-f-]{36}$/i.test(fixedId)) redirect("/admin/horarios?notice=invalid-fixed");

  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("fixed_appointments").update({ active }).eq("id", fixedId);
  if (error) {
    const notice = error.message.includes("FIXED_") ? "fixed-conflict" : "save-error";
    redirect(`/admin/horarios?notice=${notice}`);
  }
  revalidatePath("/admin/horarios");
  revalidatePath("/");
}
