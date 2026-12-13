import { hasSupabaseConfig } from "@/lib/supabase/env";
import { requireAdmin } from "@/lib/supabase/admin";
import { AdminNav } from "../AdminNav";

type HistoryRow = {
  id: number;
  booking_id: string;
  client_name: string;
  client_phone: string;
  service_name: string;
  barber_name: string;
  event_type: "snapshot" | "created" | "status_changed" | "rescheduled";
  previous_status: string | null;
  new_status: string | null;
  previous_date: string | null;
  new_date: string | null;
  previous_start_time: string | null;
  new_start_time: string | null;
  created_at: string;
};

const statusLabels: Record<string, string> = { pending: "Aguardando", confirmed: "Confirmado", cancelled: "Cancelado", completed: "Concluído" };
const formatDate = (date: string | null) => date ? new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR") : "—";
const formatTime = (time: string | null) => time?.slice(0, 5) ?? "—";

function describeEvent(item: HistoryRow) {
  if (item.event_type === "snapshot") return `Registro inicial do histórico · estado atual: ${statusLabels[item.new_status ?? ""] ?? item.new_status} · ${formatDate(item.new_date)} às ${formatTime(item.new_start_time)}`;
  if (item.event_type === "created") return `Agendado para ${formatDate(item.new_date)} às ${formatTime(item.new_start_time)} · ${statusLabels[item.new_status ?? ""] ?? item.new_status}`;
  if (item.event_type === "status_changed") return `Status alterado: ${statusLabels[item.previous_status ?? ""] ?? item.previous_status} → ${statusLabels[item.new_status ?? ""] ?? item.new_status}`;
  return `Reagendado: ${formatDate(item.previous_date)} às ${formatTime(item.previous_start_time)} → ${formatDate(item.new_date)} às ${formatTime(item.new_start_time)}`;
}

export default async function AdminHistoryPage() {
  if (!hasSupabaseConfig()) return <main className="admin-shell"><div className="admin-wrap"><p className="admin-notice">Configure o Supabase para abrir o painel administrativo.</p></div></main>;
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("booking_history").select("id,booking_id,client_name,client_phone,service_name,barber_name,event_type,previous_status,new_status,previous_date,new_date,previous_start_time,new_start_time,created_at").order("created_at", { ascending: false }).limit(300);
  const history = (data ?? []) as HistoryRow[];

  return <main className="admin-shell"><div className="admin-wrap"><AdminNav />
    <div className="admin-heading"><p className="eyebrow">CONTINENTAL · GESTÃO</p><h1>Histórico de agendamentos</h1><p>Registro de reservas, alterações de status e reagendamentos.</p></div>
    {error && <p className="admin-flash" role="alert">Não foi possível carregar o histórico. Confira se a migração de histórico foi aplicada no Supabase.</p>}
    {history.length === 0 ? <p className="admin-empty">O histórico aparecerá quando os primeiros agendamentos forem criados ou atualizados.</p> : <div className="admin-list">{history.map((item) => <article className="admin-booking admin-history-row" key={item.id}>
      <div><span className="admin-status">{item.event_type === "snapshot" ? "Registro anterior" : item.event_type === "created" ? "Novo agendamento" : item.event_type === "rescheduled" ? "Reagendamento" : "Mudança de status"}</span><h3>{item.client_name}</h3><p>{item.client_phone}</p></div>
      <div><h3>{describeEvent(item)}</h3><p>{item.service_name} · {item.barber_name}</p><p>Reserva {item.booking_id.slice(0, 8).toUpperCase()}</p></div>
      <div className="admin-history-time"><span>REGISTRADO EM</span><strong>{new Date(item.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</strong></div>
    </article>)}</div>}
  </div></main>;
}
