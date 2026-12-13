import { hasSupabaseConfig } from "@/lib/supabase/env";
import { requireAdmin } from "@/lib/supabase/admin";
import { AdminNav } from "../AdminNav";
import { updateClient } from "../actions";

type ClientRow = { id: string; full_name: string; phone: string; created_at: string };

export default async function AdminClientsPage({ searchParams }: PageProps<"/admin/clientes">) {
  if (!hasSupabaseConfig()) return <main className="admin-shell"><div className="admin-wrap"><p className="admin-notice">Configure o Supabase para abrir o painel administrativo.</p></div></main>;
  const params = await searchParams;
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("clients").select("id,full_name,phone,created_at").order("created_at", { ascending: false }).limit(500);
  const clients = (data ?? []) as ClientRow[];
  const notices: Record<string, string> = { invalid: "Confira nome e telefone.", "phone-exists": "Esse telefone já pertence a outro cadastro.", "save-error": "Não foi possível salvar os dados." };

  return <main className="admin-shell"><div className="admin-wrap"><AdminNav/><div className="admin-heading"><p className="eyebrow">CONTINENTAL · GESTÃO</p><h1>Clientes</h1><p>Contatos registrados nos agendamentos.</p></div>{typeof params.notice === "string" && <p className="admin-flash" role="status">{notices[params.notice] ?? "Cadastro atualizado."}</p>}{error && <p className="admin-flash" role="alert">Não foi possível carregar os clientes.</p>}{clients.length === 0 ? <p className="admin-empty">Os clientes aparecerão aqui depois dos primeiros agendamentos.</p> : <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Cliente</th><th>Telefone</th><th>Cadastro</th><th>Atualizar</th></tr></thead><tbody>{clients.map((client) => <tr key={client.id}><td>{client.full_name}</td><td>{client.phone}</td><td>{new Date(client.created_at).toLocaleDateString("pt-BR")}</td><td><form className="admin-client" action={updateClient}><input type="hidden" name="clientId" value={client.id}/><input name="fullName" aria-label="Nome do cliente" defaultValue={client.full_name} required minLength={2} maxLength={100}/><input name="phone" aria-label="Telefone do cliente" defaultValue={client.phone} inputMode="tel" required/><button className="admin-button" type="submit">Salvar</button></form></td></tr>)}</tbody></table></div>}</div></main>;
}
