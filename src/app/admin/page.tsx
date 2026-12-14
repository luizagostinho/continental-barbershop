import { hasSupabaseConfig } from "@/lib/supabase/env";
import { requireAdmin } from "@/lib/supabase/admin";
import { AdminNav } from "./AdminNav";
import { rescheduleBooking, updateBookingStatus } from "./actions";

type BookingRow = {
  id: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  status: "pending" | "confirmed" | "cancelled" | "completed";
  services: { name: string; price_cents: number } | null;
  barbers: { name: string } | null;
  clients: { full_name: string; phone: string } | null;
};

const statusLabels = { pending: "Aguardando", confirmed: "Confirmado", cancelled: "Cancelado", completed: "Concluído" };

export default async function AdminDashboard({ searchParams }: PageProps<"/admin">) {
  if (!hasSupabaseConfig()) return <main className="admin-shell"><div className="admin-wrap"><p className="admin-notice">Configure o Supabase para abrir o painel administrativo.</p></div></main>;
  const params = await searchParams;
  const { supabase } = await requireAdmin();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const { data, error } = await supabase.from("bookings")
    .select("id,appointment_date,start_time,end_time,status,services(name,price_cents),barbers(name),clients(full_name,phone)")
    .gte("appointment_date", today)
    .order("appointment_date")
    .order("start_time")
    .limit(150);
  const bookings = (data ?? []) as unknown as BookingRow[];
  const pending = bookings.filter((booking) => booking.status === "pending").length;
  const confirmed = bookings.filter((booking) => booking.status === "confirmed").length;

  const notices: Record<string, string> = {
    invalid: "Confira os dados e tente novamente.",
    "save-error": "Não foi possível salvar. Tente novamente.",
    "slot-taken": "Esse horário já está ocupado ou fora do expediente.",
    "day-blocked": "Esse dia está bloqueado. Remova o bloqueio antes de reagendar para essa data.",
  };

  return <main className="admin-shell"><div className="admin-wrap"><AdminNav/><div className="admin-heading"><p className="eyebrow">CONTINENTAL · GESTÃO</p><h1>Agenda</h1><p>Agendamentos a partir de hoje, em ordem de horário.</p></div>{typeof params.notice === "string" && <p className="admin-flash" role="status">{notices[params.notice] ?? "Atualização concluída."}</p>}{error && <p className="admin-flash" role="alert">Não foi possível carregar a agenda.</p>}
    <div className="admin-stats"><article className="admin-stat"><span>Agendamentos futuros</span><strong>{bookings.length}</strong></article><article className="admin-stat"><span>Aguardando confirmação</span><strong>{pending}</strong></article><article className="admin-stat"><span>Confirmados</span><strong>{confirmed}</strong></article></div>
    <h2 className="admin-section-title">Próximos horários</h2>
    {bookings.length === 0 ? <p className="admin-empty">Ainda não há agendamentos futuros.</p> : <div className="admin-list">{bookings.map((booking) => <article className="admin-booking" key={booking.id}><div><span className="admin-status">{statusLabels[booking.status]}</span><h3>{booking.clients?.full_name ?? "Cliente"}</h3><p>{booking.clients?.phone ?? "Telefone indisponível"}</p><p>{booking.services?.name} · R$ {((booking.services?.price_cents ?? 0) / 100).toFixed(2).replace(".", ",")}</p></div><div><h3>{new Date(`${booking.appointment_date}T12:00:00`).toLocaleDateString("pt-BR")} · {booking.start_time.slice(0, 5)}–{booking.end_time.slice(0, 5)}</h3><p>Com {booking.barbers?.name}</p><p>Código {booking.id.slice(0, 8).toUpperCase()}</p></div><div className="admin-actions"><form action={updateBookingStatus}><input type="hidden" name="bookingId" value={booking.id}/><select name="status" defaultValue={booking.status} aria-label="Status do agendamento">{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><button type="submit">Salvar status</button></form>{booking.status === "pending" || booking.status === "confirmed" ? <form action={rescheduleBooking}><input type="hidden" name="bookingId" value={booking.id}/><input type="date" name="date" defaultValue={booking.appointment_date} min={today} aria-label="Nova data" required/><input type="time" name="time" defaultValue={booking.start_time.slice(0, 5)} aria-label="Novo horário" required/><button type="submit">Reagendar</button></form> : null}</div></article>)}</div>}
  </div></main>;
}
