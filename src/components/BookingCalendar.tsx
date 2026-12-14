"use client";

import { useEffect, useMemo, useState } from "react";

type Props = {
  barberId: string;
  selectedDate: string;
  closedWeekdays: number[];
  onSelect: (date: string) => void;
};

const weekdayLabels = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function shopDate(offset = 0) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const date = new Date(`${today}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function dateString(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function monthString(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1, 12);
}

function monthEnd(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
}

export function BookingCalendar({ barberId, selectedDate, closedWeekdays, onSelect }: Props) {
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const [year, month] = shopDate().split("-").map(Number);
    return new Date(year, month - 1, 1, 12);
  });
  const [blockedResult, setBlockedResult] = useState<{
    key: string;
    dates: Set<string>;
    failed: boolean;
  } | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const requestKey = `${barberId}:${monthString(visibleMonth)}`;
  const currentResult = blockedResult?.key === requestKey ? blockedResult : null;
  const blockedDates = useMemo(() => currentResult?.dates ?? new Set<string>(), [currentResult]);
  const loading = currentResult === null;
  const loadFailed = currentResult?.failed ?? false;

  useEffect(() => {
    const controller = new AbortController();
    const today = shopDate();
    const lastBookableDate = shopDate(60);
    const startOfMonth = `${monthString(visibleMonth)}-01`;
    const endOfMonth = monthEnd(visibleMonth.getFullYear(), visibleMonth.getMonth());
    const fromDate = startOfMonth < today ? today : startOfMonth;
    const toDate = endOfMonth > lastBookableDate ? lastBookableDate : endOfMonth;

    async function loadBlockedDates() {
      try {
        const response = await fetch("/api/booking/unavailable-days", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ barberId, fromDate, toDate }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Unavailable dates could not be loaded");
        const result = await response.json() as { blockedDates?: unknown };
        const dates = Array.isArray(result.blockedDates)
          ? result.blockedDates.filter((value): value is string => typeof value === "string")
          : [];
        if (!controller.signal.aborted) {
          setBlockedResult({ key: requestKey, dates: new Set(dates), failed: false });
        }
      } catch {
        if (!controller.signal.aborted) {
          setBlockedResult({ key: requestKey, dates: new Set(), failed: true });
        }
      }
    }

    void loadBlockedDates();
    return () => controller.abort();
  }, [barberId, requestKey, retryVersion, visibleMonth]);

  useEffect(() => {
    if (!selectedDate) return;
    const selectedWeekday = new Date(`${selectedDate}T00:00:00.000Z`).getUTCDay();
    if (blockedDates.has(selectedDate) || closedWeekdays.includes(selectedWeekday)) onSelect("");
  }, [blockedDates, closedWeekdays, onSelect, selectedDate]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setRetryVersion((current) => current + 1);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const monthStart = `${monthString(visibleMonth)}-01`;
  const lastBookableDate = shopDate(60);
  const currentMonth = new Date(`${shopDate().slice(0, 7)}-01T12:00:00`);
  const lastBookableMonth = new Date(`${lastBookableDate.slice(0, 7)}-01T12:00:00`);
  const canGoPrevious = monthStart > `${monthString(currentMonth)}-01`;
  const canGoNext = monthString(visibleMonth) < monthString(lastBookableMonth);
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(visibleMonth);

  return <div className="booking-calendar" aria-label="Calendário de agendamento">
    <div className="booking-calendar__header">
      <button type="button" aria-label="Mês anterior" disabled={!canGoPrevious || loading} onClick={() => setVisibleMonth((current) => shiftMonth(current, -1))}>‹</button>
      <strong aria-live="polite">{monthLabel}</strong>
      <button type="button" aria-label="Próximo mês" disabled={!canGoNext || loading} onClick={() => setVisibleMonth((current) => shiftMonth(current, 1))}>›</button>
    </div>
    <div className="booking-calendar__grid" role="group" aria-label={monthLabel}>
      {weekdayLabels.map((label) => <span className="booking-calendar__weekday" key={label}>{label}</span>)}
      {Array.from({ length: offset }, (_, index) => <span className="booking-calendar__empty" aria-hidden="true" key={`empty-${index}`} />)}
      {Array.from({ length: days }, (_, index) => {
        const day = index + 1;
        const value = dateString(year, month, day);
        const isPast = value < shopDate();
        const isBlocked = blockedDates.has(value);
        const isClosed = closedWeekdays.includes(new Date(`${value}T00:00:00.000Z`).getUTCDay());
        const isBeyondBookingWindow = value > lastBookableDate;
        const disabled = isPast || isBlocked || isClosed || isBeyondBookingWindow || loading;
        const stateClass = isPast ? " booking-calendar__day--past"
          : isBlocked ? " booking-calendar__day--blocked"
            : isClosed ? " booking-calendar__day--closed" : "";
        return <button
          type="button"
          key={value}
          className={`booking-calendar__day${stateClass}${selectedDate === value ? " is-selected" : ""}`}
          aria-label={`${day} de ${monthLabel}${isBlocked ? ", dia bloqueado" : isClosed ? ", barbearia fechada" : isPast ? ", data passada" : ""}`}
          aria-pressed={selectedDate === value}
          disabled={disabled}
          onClick={() => {
            onSelect(value);
          }}
        >{day}</button>;
      })}
    </div>
    <div className="booking-calendar__legend" aria-label="Legenda do calendário">
      <span><i className="booking-calendar__legend-blocked" /> Indisponível</span>
      <span><i className="booking-calendar__legend-closed" /> Fechado</span>
      <span><i className="booking-calendar__legend-past" /> Data passada</span>
    </div>
    {loading && <p className="booking-calendar__message" role="status">Consultando dias disponíveis…</p>}
    {loadFailed && <div className="booking-calendar__error" role="status"><p className="booking-calendar__message">Não foi possível carregar os bloqueios agora. Os horários serão conferidos ao selecionar uma data.</p><button type="button" onClick={() => setRetryVersion((current) => current + 1)}>Tentar novamente</button></div>}
  </div>;
}
