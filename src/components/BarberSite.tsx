"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { gsap, useGSAP } from "@/lib/gsap";
import { minutesLabel, starterBarbers, starterServices, type BookingService } from "@/lib/booking-catalog";
import { hasSupabaseConfig } from "@/lib/supabase/env";
import { createClient as createSupabaseClient } from "@/lib/supabase/client";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { BookingCalendar } from "@/components/BookingCalendar";

const photos = [
  { src: "/images/craft.jpg", alt: "Barbeiro trabalhando em um corte com precisão", label: "Precisão em cada gesto" },
  { src: "/images/interior-new.jpg", alt: "Interior acolhedor de uma barbearia premium", label: "Um espaço para desacelerar" },
  { src: "/images/detail.jpg", alt: "Ferramentas de barbearia preparadas para o atendimento", label: "O cuidado está nos detalhes" },
];

function Brand({ footer = false }: { footer?: boolean }) {
  return <a href="#inicio" className={`brand${footer ? " brand--footer" : ""}`} aria-label="Continental Barbearia, início"><Image src="/brand/continental.png" alt="Continental Barbershop" width={100} height={100} priority /><span>CONTINENTAL<small>BARBERSHOP</small></span></a>;
}

export function BarberSite() {
  const root = useRef<HTMLElement>(null);
  const [services, setServices] = useState<BookingService[]>(starterServices);
  const [barbers, setBarbers] = useState(starterBarbers);
  const [service, setService] = useState(starterServices[0].id);
  const [barber, setBarber] = useState(starterBarbers[0].id);
  const [closedWeekdays, setClosedWeekdays] = useState([0]);
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState("");
  const [slots, setSlots] = useState<string[]>([]);
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [bookingReference, setBookingReference] = useState("");
  const [bookingError, setBookingError] = useState("");
  const [bookingBusy, setBookingBusy] = useState(false);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityRefresh, setAvailabilityRefresh] = useState(0);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetVersion, setTurnstileResetVersion] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const handleTurnstileToken = useCallback((token: string | null) => setTurnstileToken(token), []);
  const handleDateSelect = useCallback((nextDate: string) => {
    setDate(nextDate);
    setSlot("");
    setSlots([]);
    setConfirmed(false);
  }, []);

  useGSAP(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const intro = gsap.timeline({ defaults: { ease: "power3.out" } });
    intro.fromTo(".hero__image", { scale: 1.09 }, { scale: 1, duration: 1.8, ease: "power2.out" }, 0)
      .fromTo(".hero__eyebrow", { x: -22, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: 0.7 }, 0.25)
      .fromTo(".hero__title", { y: 22, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.8 }, 0.32)
      .fromTo(".hero__copy", { x: 22, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: 0.7 }, 0.42)
      .fromTo(".hero__actions", { y: 16, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.7 }, 0.52);
    const revealDistance = window.innerWidth < 650 ? 16 : 26;
    gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((el, index) => {
      const direction = index % 3;
      const from = direction === 0 ? { x: 0, y: 24 } : direction === 1 ? { x: -revealDistance, y: 0 } : { x: revealDistance, y: 0 };
      gsap.fromTo(el, { ...from, autoAlpha: 0 }, { x: 0, y: 0, autoAlpha: 1, duration: 0.8, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 86%", once: true } });
    });
    gsap.to(".hero__image", { yPercent: 8, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: 0.6 } });
  }, { scope: root });

  useEffect(() => {
    const onHash = () => setMenuOpen(false);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    let active = true;
    const supabase = createSupabaseClient();

    async function loadOptions() {
      const [{ data: dbServices }, { data: dbBarbers }, { data: dbHours }] = await Promise.all([
        supabase.from("services").select("id,name,price_cents,duration_minutes").eq("active", true).order("name"),
        supabase.from("barbers").select("id,name").eq("active", true).order("name"),
        supabase.from("business_hours").select("weekday,is_open"),
      ]);
      if (!active) return;
      if (dbServices?.length) {
        setServices(dbServices.map((item) => ({
          id: item.id,
          name: item.name,
          priceCents: item.price_cents,
          durationMinutes: item.duration_minutes,
          time: minutesLabel(item.duration_minutes),
          price: item.price_cents / 100,
        })));
      }
      if (dbBarbers?.length) {
        setBarbers(dbBarbers);
        setBarber((current) => dbBarbers.some((item) => item.id === current) ? current : dbBarbers[0].id);
      }
      if (dbHours?.length) setClosedWeekdays(dbHours.filter((item) => !item.is_open).map((item) => item.weekday));
    }

    void loadOptions();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!hasSupabaseConfig() || !date || !service || !barber) return;

    let active = true;
    const controller = new AbortController();
    async function loadSlots() {
      setAvailabilityBusy(true);
      setBookingError("");
      try {
        const response = await fetch("/api/booking/availability", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date, serviceId: service, barberId: barber }),
          signal: controller.signal,
        });
        const result = await response.json() as {
          slots?: { slot_time: string }[];
        };

        if (!active) return;
        if (!response.ok) setBookingError("Não foi possível consultar os horários agora.");
        else setSlots((result.slots ?? []).map((item) => item.slot_time.slice(0, 5)));
      } catch {
        if (active) setBookingError("Não foi possível consultar os horários agora.");
      } finally {
        if (active) setAvailabilityBusy(false);
      }
    }

    void loadSlots();

    return () => {
      active = false;
      controller.abort();
    };
  }, [date, service, barber, availabilityRefresh]);

  async function submitBooking(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBookingError("");
    setConfirmed(false);
    if (!hasSupabaseConfig()) {
      setBookingError("O agendamento online está aguardando a configuração do banco de dados.");
      return;
    }
    if (!turnstileToken) {
      setBookingError("Conclua a verificação de segurança para continuar.");
      return;
    }

    setBookingBusy(true);
    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName,
          clientPhone,
          serviceId: service,
          barberId: barber,
          date,
          startTime: slot,
          turnstileToken,
        }),
      });
      const result = await response.json() as { bookingId?: string; error?: string };

      if (!response.ok) {
        if (result.error === "slot_unavailable") {
          setBookingError("Esse horário acabou de ficar indisponível. Escolha outro horário.");
          setAvailabilityRefresh((version) => version + 1);
        } else if (result.error === "invalid_phone") {
          setBookingError("Confira o telefone informado e tente novamente.");
        } else if (result.error === "rate_limited") {
          setBookingError("Muitas tentativas em pouco tempo. Aguarde um pouco e tente novamente.");
        } else if (result.error === "captcha_invalid") {
          setBookingError("A verificação expirou ou não foi concluída. Tente novamente.");
        } else {
          setBookingError("Não foi possível salvar o agendamento. Tente novamente em instantes.");
        }
        return;
      }

      setBookingReference(String(result.bookingId ?? ""));
      setConfirmed(true);
      setAvailabilityRefresh((version) => version + 1);
    } catch {
      setBookingError("Não foi possível conectar ao sistema de agendamento.");
    } finally {
      setBookingBusy(false);
      setTurnstileToken(null);
      setTurnstileResetVersion((version) => version + 1);
    }
  }

  return <main ref={root}>
    <header className="header"><Brand /><nav className={menuOpen ? "nav nav--open" : "nav"} aria-label="Navegação principal"><a href="#experiencia">A experiência</a><a href="#servicos">Serviços</a><a href="#equipe">Nossa equipe</a><a href="#visite">Visite-nos</a></nav><a className="header__cta" href="#agendar">Reservar horário <span>↗</span></a><button className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}><i/><i/></button></header>

    <section className="hero" id="inicio"><div className="hero__image" role="img" aria-label="Barbeiro em atendimento em uma barbearia elegante"/><div className="hero__shade"/><div className="hero__content"><p className="eyebrow hero__eyebrow"><span/> ESTILO · CONFIANÇA · ATITUDE</p><h1 className="hero__title">Seu estilo,<br/><em>nossa paixão.</em></h1><p className="hero__copy">Mais do que um corte. Um momento seu.<br className="desktop-only"/> Técnica apurada, presença e cuidado de verdade.</p><div className="hero__actions"><a className="button button--gold" href="#agendar">Agendar experiência <span>↗</span></a><a className="text-link" href="#experiencia">Conheça a Continental <span>↓</span></a></div></div><div className="hero__caption"><span>01 / 04</span><span>CONTINENTAL · BARBEARIA</span></div></section>

    <section className="intro section" id="experiencia" data-reveal><p className="eyebrow"><span/> A BARBEARIA</p><div className="intro__grid"><h2>O visual muda.<br/><em>A confiança fica.</em></h2><p>Há uma diferença entre simplesmente cortar o cabelo e sair se sentindo bem consigo mesmo. Na Continental, cada detalhe tem intenção: a conversa, a técnica, o acabamento. Você chega como é. Sai ainda mais você.</p></div><div className="intro__rule"><span>TRADIÇÃO · TÉCNICA · CUIDADO</span><span>NO SEU RITMO, EM CADA DETALHE.</span></div></section>

    <section className="services section" id="servicos"><div className="section-head" data-reveal><div><p className="eyebrow"><span/> NOSSO MENU</p><h2>Feito com técnica.<br/><em>Finalizado com tempo.</em></h2></div><p>Sem pressa, sem atalhos.<br/>Só o cuidado que você merece.</p></div><div className="service-list">{services.map((item, i) => <article className="service" key={item.name} data-reveal><span className="service__index">0{i + 1}</span><div className="service__main"><h3>{item.name}</h3><p>{item.time}</p></div><span className="service__price">R$ {item.price.toFixed(2).replace(".", ",")}</span><a href="#agendar" aria-label={`Agendar ${item.name}`}>↗</a></article>)}</div></section>

    <section className="gallery section" id="equipe"><div className="section-head" data-reveal><div><p className="eyebrow"><span/> A NOSSA CASA</p><h2>Uma boa conversa.<br/><em>Um corte impecável.</em></h2></div><p>Profissionais que entendem<br/>que cada detalhe importa.</p></div><div className="gallery__grid">{photos.map((photo, i) => <figure className={`gallery__item gallery__item--${i + 1}`} key={photo.src} data-reveal><Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 700px) 90vw, 40vw"/><figcaption><span>0{i + 1}</span>{photo.label}</figcaption></figure>)}</div><div className="team-note" data-reveal><div className="team-note__mark">C.</div><div><p className="eyebrow">QUEM CUIDA DE VOCÊ</p><h3>Experiência que se percebe.<br/><em>Talento que se confia.</em></h3></div><p>Eduardo Souza. Técnica e cuidado em cada atendimento.</p></div></section>

    <section className="booking section" id="agendar"><div className="booking__intro" data-reveal><p className="eyebrow"><span/> SEU PRÓXIMO HORÁRIO</p><h2>Seu tempo.<br/><em>Bem aproveitado.</em></h2><p>Escolha o serviço, encontre seu barbeiro e reserve o melhor horário. O resto deixa com a gente.</p><div className="booking__hours"><span>HORÁRIO DE ATENDIMENTO</span><strong>SEG – SÁB <i/> 09h às 20h</strong></div></div><form className="booking-card" onSubmit={submitBooking} data-reveal>
      <div className="booking-card__head"><span>RESERVA ONLINE</span><span>01 — 04</span></div>
      <fieldset><legend><span>01</span> Escolha o serviço</legend><div className="choice-grid">{services.map((s) => <button type="button" key={s.id} className={service === s.id ? "choice is-selected" : "choice"} onClick={() => { setService(s.id); setSlot(""); setSlots([]); setConfirmed(false); }}><span>{s.name}</span><small>R$ {s.price.toFixed(2).replace(".", ",")} · {s.time}</small><i>{service === s.id ? "✓" : ""}</i></button>)}</div></fieldset>
      <div className="booking-card__row"><label>SEU BARBEIRO<select value={barber} onChange={(e) => { setBarber(e.target.value); setSlot(""); setSlots([]); setConfirmed(false); }}>{barbers.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><div className="booking-calendar-field"><span>DATA</span><BookingCalendar barberId={barber} selectedDate={date} closedWeekdays={closedWeekdays} onSelect={handleDateSelect}/></div></div>
      <fieldset><legend><span>02</span> Selecione o horário</legend><div className="slots">{slots.map((s) => <button type="button" key={s} className={slot === s ? "slot is-selected" : "slot"} onClick={() => { setSlot(s); setConfirmed(false); }}>{s}</button>)}</div>{availabilityBusy ? <small className="field-hint">Consultando horários...</small> : slots.length === 0 ? <small className="field-hint">{date ? "Não há horários disponíveis nesta data." : "Escolha uma data para consultar os horários."}</small> : null}</fieldset>
      <label className="customer">SEU NOME<input type="text" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Como podemos chamar você?" autoComplete="name" minLength={2} maxLength={100} required/></label>
      <label className="customer">SEU TELEFONE<input type="tel" value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} placeholder="(16) 99999-9999" autoComplete="tel" inputMode="tel" maxLength={32} required/></label>
      <TurnstileWidget onToken={handleTurnstileToken} resetVersion={turnstileResetVersion}/>
      <button className="button button--gold booking-submit" type="submit" disabled={!hasSupabaseConfig() || !slot || !turnstileToken || bookingBusy || availabilityBusy}>{bookingBusy ? "Salvando..." : "Confirmar reserva"} <span>↗</span></button>
      {!hasSupabaseConfig() && <p className="booking-error" role="status">O agendamento será ativado após configurar o Supabase.</p>}
      {bookingError && <p className="booking-error" role="alert">{bookingError}</p>}
      {confirmed && <p className="booking-success" role="status">Agendamento registrado para {services.find((item) => item.id === service)?.name.toLowerCase()}, com {barbers.find((item) => item.id === barber)?.name}, em {new Date(`${date}T12:00:00`).toLocaleDateString("pt-BR")} às {slot}. Guarde o código {bookingReference.slice(0, 8).toUpperCase()}.</p>}
      <p className="booking-card__foot">Seu telefone identifica seus agendamentos. Os dados ficam visíveis somente à equipe.</p>
    </form></section>

    <section className="visit section" id="visite" data-reveal><div className="visit__intro"><p className="eyebrow"><span/> ENCONTRE A CONTINENTAL</p><h2>A gente te<br/><em>espera em Ibaté.</em></h2><p className="visit__note">Seu próximo corte começa com uma visita.<br className="desktop-only"/> Chegue, relaxe e aproveite o café por nossa conta.</p></div><div className="visit__details"><p><small>ONDE ESTAMOS</small><strong>Rua Araraquara, 353</strong><span>Ibaté / São Paulo</span></p><p><small>QUANDO VISITAR</small><strong>Segunda a sábado</strong><span>Das 09h às 20h</span></p><a className="button button--gold visit__map-button" href="https://maps.google.com/?q=Rua+Araraquara,+353,+Ibat%C3%A9,+SP" target="_blank" rel="noreferrer">Como chegar <span>↗</span></a></div></section>

    <footer className="footer"><Brand footer/><p>Estilo, atitude e cuidado<br/>em cada detalhe.</p><div className="footer__right"><a href="#inicio">Voltar ao início ↑</a><span>© {new Date().getFullYear()} Continental Barbearia</span></div></footer>
  </main>;
}
