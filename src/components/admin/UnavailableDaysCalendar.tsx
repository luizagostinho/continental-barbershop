"use client";

import { useEffect, useMemo, useState } from "react";
import {
  createAdminBarberDayBlocks,
  listAdminBarberDayBlocks,
  removeAdminBarberDayBlock,
} from "@/app/admin/actions";

type Barber = { id: string; name: string };
type DayBlock = {
  id: string;
  barber_id: string;
  blocked_date: string;
  reason: string | null;
  created_at: string;
};
type Conflict = {
  date: string;
  time: string;
  clientName: string;
  serviceName: string;
  status: "pending" | "confirmed";
};

const reasons = [
  ["day_off", "Folga"],
  ["vacation", "Férias"],
  ["holiday", "Feriado"],
  ["personal_commitment", "Compromisso pessoal"],
  ["other", "Outros"],
] as const;
const reasonLabels = Object.fromEntries(reasons) as Record<string, string>;
const weekdays = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function shopDate(offset = 0) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const date = new Date(`${today}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function dateString(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function formatDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function monthString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function UnavailableDaysCalendar({ barbers, initialMonth }: {
  barbers: Barber[];
  initialMonth: string;
}) {
  const [barberId, setBarberId] = useState(barbers[0]?.id ?? "");
  const [month, setMonth] = useState(() => {
    const [year, monthNumber] = initialMonth.split("-").map(Number);
    return new Date(year, monthNumber - 1, 1, 12);
  });
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocksResult, setBlocksResult] = useState<{
    key: string;
    blocks: DayBlock[];
    error: "migration_missing" | "permission_denied" | "unavailable" | "invalid_request" | null;
  } | null>(null);
  const requestKey = `${barberId}:${monthString(month)}`;
  const currentBlocksResult = blocksResult?.key === requestKey ? blocksResult : null;
  const blocks = useMemo(() => currentBlocksResult?.blocks ?? [], [currentBlocksResult]);
  const loading = currentBlocksResult === null;
  const loadError = currentBlocksResult?.error ?? null;

  async function refreshBlocks(forMonth = month, forBarber = barberId) {
    if (!forBarber) return;
    const result = await listAdminBarberDayBlocks(monthString(forMonth), forBarber);
    setBlocksResult({
      key: `${forBarber}:${monthString(forMonth)}`,
      blocks: result.ok ? result.blocks as DayBlock[] : [],
      error: result.ok ? null : result.reason,
    });
  }

  useEffect(() => {
    if (!barberId) return;
    let active = true;
    void listAdminBarberDayBlocks(monthString(month), barberId).then((result) => {
      if (!active) return;
      setBlocksResult({
        key: `${barberId}:${monthString(month)}`,
        blocks: result.ok ? result.blocks as DayBlock[] : [],
        error: result.ok ? null : result.reason,
      });
    });
    return () => { active = false; };
  }, [month, barberId]);

  const blockedByDate = useMemo(() => new Map(blocks.map((block) => [block.blocked_date, block])), [blocks]);
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const firstDayOffset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(month);
  const today = shopDate();
  const selectedSet = useMemo(() => new Set(selectedDates), [selectedDates]);

  async function handleCreate() {
    if (!barberId || selectedDates.length === 0 || busy) return;
    setBusy(true);
    setNotice("");
    setConflicts([]);
    try {
      const result = await createAdminBarberDayBlocks({
        barberId,
        dates: [...selectedDates].sort(),
        reason: reason || null,
      });
      if (result.ok) {
        setNotice(result.insertedCount > 0 ? "Dias marcados como indisponíveis." : "Esses dias já estavam bloqueados.");
        setSelectedDates([]);
        await refreshBlocks();
      } else if (result.kind === "bookings_exist") {
        setConflicts(result.conflicts);
        setNotice("Há reservas ativas nessas datas. Nenhum bloqueio foi criado.");
      } else if (result.kind === "barber_unavailable") {
        setNotice("O barbeiro selecionado não está ativo.");
      } else if (result.kind === "invalid") {
        setNotice("Confira as datas selecionadas e o motivo do bloqueio.");
      } else {
        setNotice("Não foi possível criar os bloqueios. Tente novamente.");
      }
    } catch {
      setNotice("Não foi possível criar os bloqueios. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(block: DayBlock) {
    if (busy || !window.confirm(`Desbloquear ${formatDate(block.blocked_date)}?`)) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await removeAdminBarberDayBlock(block.id);
      if (result.ok) {
        setNotice("Bloqueio removido.");
        await refreshBlocks();
      } else {
        setNotice("Não foi possível remover esse bloqueio. Atualize a página e tente novamente.");
      }
    } catch {
      setNotice("Não foi possível remover esse bloqueio. Atualize a página e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="admin-card admin-unavailable-card" id="dias-indisponiveis">
    <div className="admin-unavailable-heading">
      <div>
        <h2 className="admin-section-title">Dias indisponíveis</h2>
        <p className="admin-description">Marque folgas e outros dias sem atendimento. Reservas existentes continuam intactas.</p>
      </div>
      {barbers.length > 1 && <label className="admin-unavailable-barber">Barbeiro
        <select value={barberId} onChange={(event) => {
          setBarberId(event.target.value);
          setSelectedDates([]);
          setConflicts([]);
          setNotice("");
        }}>
          {barbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.name}</option>)}
        </select>
      </label>}
    </div>

    {barbers.length === 0 ? <p className="admin-empty">Cadastre um barbeiro ativo para configurar os dias indisponíveis.</p> : <>
      <div className="admin-unavailable-layout">
        <div className="admin-day-calendar">
          <div className="admin-day-calendar__header">
            <button type="button" aria-label="Mês anterior" disabled={loading} onClick={() => setMonth((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1, 12))}>‹</button>
            <strong aria-live="polite">{monthLabel}</strong>
            <button type="button" aria-label="Próximo mês" disabled={loading} onClick={() => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1, 12))}>›</button>
          </div>
          <div className="admin-day-calendar__grid" role="group" aria-label={monthLabel}>
            {weekdays.map((day) => <span className="admin-day-calendar__weekday" key={day}>{day}</span>)}
            {Array.from({ length: firstDayOffset }, (_, index) => <span aria-hidden="true" className="admin-day-calendar__empty" key={`blank-${index}`} />)}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const value = dateString(year, monthIndex, index + 1);
              const block = blockedByDate.get(value);
              const isPast = value < today;
              const isSelected = selectedSet.has(value);
              return <button
                type="button"
                key={value}
                className={`admin-day-calendar__day${block ? " is-blocked" : ""}${isPast ? " is-past" : ""}${isSelected ? " is-selected" : ""}`}
                aria-label={`${index + 1} de ${monthLabel}${block ? ", bloqueado" : isPast ? ", data passada" : ""}`}
                aria-pressed={isSelected}
                disabled={loading || Boolean(loadError) || isPast || Boolean(block)}
                onClick={() => {
                  setNotice("");
                  setConflicts([]);
                  setSelectedDates((current) => isSelected
                    ? current.filter((date) => date !== value)
                    : [...current, value].sort());
                }}
              >{index + 1}</button>;
            })}
          </div>
          <div className="admin-day-calendar__legend">
            <span><i className="is-blocked" /> Bloqueado</span>
            <span><i className="is-selected" /> Selecionado</span>
            <span><i className="is-past" /> Data passada</span>
          </div>
        </div>

        <div className="admin-day-block-form">
          <p className="admin-day-block-form__label">Datas selecionadas</p>
          {selectedDates.length === 0
            ? <p className="admin-description">Escolha um ou mais dias futuros no calendário.</p>
            : <div className="admin-day-block-form__dates">{selectedDates.map((date) => <span key={date}>{formatDate(date)}</span>)}</div>}
          {selectedDates.length > 31 && <p className="admin-description" role="alert">Bloqueie até 31 datas por confirmação.</p>}
          <label>Motivo (opcional)
            <select value={reason} onChange={(event) => setReason(event.target.value)}>
              <option value="">Sem motivo informado</option>
              {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <button className="admin-button" type="button" disabled={busy || loading || Boolean(loadError) || selectedDates.length === 0 || selectedDates.length > 31} onClick={() => void handleCreate()}>
            {busy ? "Verificando…" : "Confirmar bloqueio"}
          </button>
        </div>
      </div>

      {loadError === "migration_missing" && <p className="admin-flash" role="alert">A tabela ou RPC de bloqueios não foi encontrada. Confirme se a migration de dias indisponíveis foi aplicada.</p>}
      {loadError === "permission_denied" && <p className="admin-flash" role="alert">O usuário autenticado não tem permissão para consultar os bloqueios. Confira a autorização de administrador e a política de leitura.</p>}
      {loadError === "unavailable" && <p className="admin-flash" role="alert">Não foi possível carregar os bloqueios agora. Tente novamente.</p>}
      {loadError === "invalid_request" && <p className="admin-flash" role="alert">Não foi possível consultar este mês e barbeiro.</p>}
      {notice && <p className={conflicts.length > 0 ? "admin-flash admin-flash--warning" : "admin-flash"} role={conflicts.length > 0 ? "alert" : "status"}>{notice}</p>}
      {conflicts.length > 0 && <div className="admin-day-conflicts" role="alert">
        <p>Revise estas reservas antes de tentar bloquear novamente. Nenhuma reserva foi alterada.</p>
        <ul>{conflicts.map((conflict, index) => <li key={`${conflict.date}-${conflict.time}-${index}`}>
          <strong>{formatDate(conflict.date)} · {conflict.time}</strong>
          <span>{conflict.clientName} · {conflict.serviceName} · {conflict.status === "confirmed" ? "Confirmado" : "Aguardando"}</span>
        </li>)}</ul>
        <p>Reagende ou cancele manualmente as reservas pela agenda. Depois, tente confirmar o bloqueio novamente.</p>
      </div>}

      <div className="admin-day-block-list">
        <h3>Bloqueios deste mês</h3>
        {loading ? <p className="admin-description">Carregando bloqueios…</p>
          : blocks.length === 0 ? <p className="admin-description">Nenhum dia bloqueado neste mês.</p>
            : blocks.map((block) => <article className="admin-day-block-row" key={block.id}>
              <div><strong>{formatDate(block.blocked_date)}</strong><span>{block.reason ? reasonLabels[block.reason] ?? block.reason : "Sem motivo informado"}</span></div>
              <button className="admin-button admin-button--secondary" type="button" disabled={busy} onClick={() => void handleRemove(block)}>Desbloquear</button>
            </article>)}
      </div>
    </>}
  </section>;
}
