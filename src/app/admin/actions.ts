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
    const notice = error.message.includes("SLOT_TAKEN") || error.message.includes("SLOT_UNAVAILABLE") ? "slot-taken" : "save-error";
    redirect(`/admin?notice=${notice}`);
  }

  revalidatePath("/admin");
  revalidatePath("/admin/historico");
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
