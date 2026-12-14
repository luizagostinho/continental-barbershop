import { hasSupabaseConfig } from "@/lib/supabase/env";
import { requireAdmin } from "@/lib/supabase/admin";
import { AdminNav } from "../AdminNav";
import { createFixedAppointment, setFixedAppointmentActive, updateBusinessHours } from "../actions";
import { UnavailableDaysCalendar } from "@/components/admin/UnavailableDaysCalendar";

const weekdays = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
type HoursRow = { weekday: number; opens_at: string; closes_at: string; is_open: boolean };
type FixedRow = {
  id: string; weekday: number; start_time: string; duration_minutes: number; active: boolean;
  clients: { full_name: string; phone: string } | null;
  services: { name: string } | null;
  barbers: { name: string } | null;
};

export default async function AdminHoursPage({ searchParams }: PageProps<"/admin/horarios">) {
  if (!hasSupabaseConfig()) return <main className="admin-shell"><div className="admin-wrap"><p className="admin-notice">Configure o Supabase para abrir o painel administrativo.</p></div></main>;
  const params = await searchParams;
  const { supabase } = await requireAdmin();
  const [hoursResult, servicesResult, barbersResult, fixedResult] = await Promise.all([
    supabase.from("business_hours").select("weekday,opens_at,closes_at,is_open").order("weekday"),
    supabase.from("services").select("id,name,duration_minutes").eq("active", true).order("name"),
    supabase.from("barbers").select("id,name").eq("active", true).order("name"),
    supabase.from("fixed_appointments").select("id,weekday,start_time,duration_minutes,active,clients(full_name,phone),services(name),barbers(name)").order("weekday").order("start_time"),
  ]);
  const hours = (hoursResult.data ?? []) as HoursRow[];
  const fixedAppointments = (fixedResult.data ?? []) as unknown as FixedRow[];
  const services = servicesResult.data ?? [];
  const barbers = barbersResult.data ?? [];
  const currentMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7);
  const notices: Record<string, string> = {
    saved: "Dias e horários atualizados.",
    "fixed-saved": "Cliente fixo adicionado à agenda semanal.",
    "invalid-hours": "Confira os horários de abertura e fechamento.",
    "invalid-fixed": "Confira os dados do cliente e o horário escolhido.",
    "outside-hours": "Esse horário fixo fica fora do expediente do dia.",
    "fixed-conflict": "Esse horário se sobrepõe a outro compromisso fixo.",
    "hours-conflict": "Há agendamentos nesse dia. Reagende ou cancele antes de alterar o expediente.",
    "save-error": "Não foi possível salvar. Confira o banco e tente novamente.",
  };

  return <main className="admin-shell"><div className="admin-wrap"><AdminNav />
    <div className="admin-heading"><p className="eyebrow">CONTINENTAL · GESTÃO</p><h1>Horários e clientes fixos</h1><p>Configure os dias de atendimento e reserve horários semanais para seus clientes frequentes.</p></div>
    {typeof params.notice === "string" && <p className="admin-flash" role="status">{notices[params.notice] ?? "Atualização concluída."}</p>}
    {(hoursResult.error || servicesResult.error || barbersResult.error || fixedResult.error) && <p className="admin-flash" role="alert">Não foi possível carregar todas as configurações. Confira se a migração de horários foi aplicada no Supabase.</p>}

    <section className="admin-card admin-hours-card"><h2 className="admin-section-title">Dias e expediente</h2><p className="admin-description">Os horários publicados aqui controlam os horários disponíveis para reserva no site.</p>
      <form action={updateBusinessHours}>
        <div className="admin-hours-grid admin-hours-grid--head"><span>Dia</span><span>Atendimento</span><span>Abre</span><span>Fecha</span></div>
        {weekdays.map((label, weekday) => {
          const row = hours.find((item) => item.weekday === weekday);
          return <div className="admin-hours-grid" key={weekday}><strong>{label}</strong><label className="admin-open-toggle"><input type="checkbox" name={`isOpen-${weekday}`} defaultChecked={row?.is_open ?? false} /> Aberto</label><input type="time" name={`opensAt-${weekday}`} defaultValue={row?.opens_at.slice(0, 5) ?? "09:00"} aria-label={`${label}: abre`} required /><input type="time" name={`closesAt-${weekday}`} defaultValue={row?.closes_at.slice(0, 5) ?? "20:00"} aria-label={`${label}: fecha`} required /></div>;
        })}
        <button className="admin-button" type="submit">Salvar expediente</button>
      </form>
    </section>

    <section className="admin-card admin-fixed-card"><h2 className="admin-section-title">Adicionar cliente fixo</h2><p className="admin-description">O horário se repete toda semana e fica bloqueado para novas reservas online.</p>
      {services.length === 0 || barbers.length === 0 ? <p className="admin-empty">Cadastre um serviço e um barbeiro ativos para criar horários fixos.</p> : <form className="admin-fixed-form" action={createFixedAppointment}>
        <label>Nome do cliente<input name="fullName" autoComplete="name" minLength={2} maxLength={100} required /></label>
        <label>Telefone<input name="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="(16) 99999-9999" required /></label>
        <label>Serviço<select name="serviceId" required>{services.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.duration_minutes} min</option>)}</select></label>
        <label>Barbeiro<select name="barberId" required>{barbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.name}</option>)}</select></label>
        <label>Dia da semana<select name="weekday" required>{weekdays.map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
        <label>Horário<input name="startTime" type="time" step={900} required /></label>
        <button className="admin-button" type="submit">Reservar horário fixo</button>
      </form>}
    </section>

    <UnavailableDaysCalendar barbers={barbers} initialMonth={currentMonth} />

    <h2 className="admin-section-title">Agenda recorrente</h2>
    {fixedAppointments.length === 0 ? <p className="admin-empty">Nenhum cliente fixo cadastrado.</p> : <div className="admin-list">{fixedAppointments.map((item) => <article className="admin-booking admin-fixed-row" key={item.id}>
      <div><span className={`admin-status${item.active ? "" : " admin-status--inactive"}`}>{item.active ? "Ativo" : "Pausado"}</span><h3>{item.clients?.full_name ?? "Cliente"}</h3><p>{item.clients?.phone ?? "Telefone indisponível"}</p></div>
      <div><h3>{weekdays[item.weekday]} · {item.start_time.slice(0, 5)}</h3><p>{item.services?.name} · {item.duration_minutes} min</p><p>Com {item.barbers?.name}</p></div>
      <form action={setFixedAppointmentActive}><input type="hidden" name="fixedId" value={item.id}/><input type="hidden" name="active" value={item.active ? "false" : "true"}/><button className="admin-button admin-button--secondary" type="submit">{item.active ? "Pausar horário" : "Reativar horário"}</button></form>
    </article>)}</div>}
  </div></main>;
}
