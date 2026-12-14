import Link from "next/link";
import { signOutAdmin } from "./actions";

export function AdminNav() {
  return <header className="admin-topbar"><Link className="admin-brand" href="/admin"><strong>C.</strong><span>CONTINENTAL<small>PAINEL ADMINISTRATIVO</small></span></Link><nav aria-label="Navegação administrativa"><Link href="/admin">Agenda</Link><Link href="/admin/horarios">Horários fixos</Link><Link href="/admin/horarios#dias-indisponiveis">Dias indisponíveis</Link><Link href="/admin/clientes">Clientes</Link><Link href="/admin/historico">Histórico</Link><form action={signOutAdmin}><button type="submit">Sair</button></form></nav></header>;
}
