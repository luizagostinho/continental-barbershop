"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { gsap, useGSAP } from "@/lib/gsap";

const services = [
  { name: "Barba", detail: "", price: 25, time: "20min" },
  { name: "Corte", detail: "", price: 40, time: "30min" },
  { name: "Corte e barba", detail: "", price: 55, time: "40min" },
  { name: "Corte e sobrancelha", detail: "", price: 45, time: "30min" },
  { name: "Pezinho", detail: "", price: 20, time: "10min" },
  { name: "Sobrancelha", detail: "", price: 15, time: "05min" },
];
const barbers = ["Eduardo Souza"];
const slots = ["09:00", "10:00", "11:00", "13:00", "14:00", "15:00", "16:00", "17:00"];
const localToday = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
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
  const [service, setService] = useState(0);
  const [barber, setBarber] = useState(barbers[0]);
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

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

  function submitBooking(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setConfirmed(true);
  }

  return <main ref={root}>
    <header className="header"><Brand /><nav className={menuOpen ? "nav nav--open" : "nav"} aria-label="Navegação principal"><a href="#experiencia">A experiência</a><a href="#servicos">Serviços</a><a href="#equipe">Nossa equipe</a><a href="#visite">Visite-nos</a></nav><a className="header__cta" href="#agendar">Reservar horário <span>↗</span></a><button className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}><i/><i/></button></header>

    <section className="hero" id="inicio"><div className="hero__image" role="img" aria-label="Barbeiro em atendimento em uma barbearia elegante"/><div className="hero__shade"/><div className="hero__content"><p className="eyebrow hero__eyebrow"><span/> ESTILO · CONFIANÇA · ATITUDE</p><h1 className="hero__title">Seu estilo,<br/><em>nossa paixão.</em></h1><p className="hero__copy">Mais do que um corte. Um momento seu.<br className="desktop-only"/> Técnica apurada, presença e cuidado de verdade.</p><div className="hero__actions"><a className="button button--gold" href="#agendar">Agendar experiência <span>↗</span></a><a className="text-link" href="#experiencia">Conheça a Continental <span>↓</span></a></div></div><div className="hero__caption"><span>01 / 04</span><span>CONTINENTAL · BARBEARIA</span></div></section>

    <section className="intro section" id="experiencia" data-reveal><p className="eyebrow"><span/> A BARBEARIA</p><div className="intro__grid"><h2>O visual muda.<br/><em>A confiança fica.</em></h2><p>Há uma diferença entre simplesmente cortar o cabelo e sair se sentindo bem consigo mesmo. Na Continental, cada detalhe tem intenção: a conversa, a técnica, o acabamento. Você chega como é. Sai ainda mais você.</p></div><div className="intro__rule"><span>TRADIÇÃO · TÉCNICA · CUIDADO</span><span>NO SEU RITMO, EM CADA DETALHE.</span></div></section>

    <section className="services section" id="servicos"><div className="section-head" data-reveal><div><p className="eyebrow"><span/> NOSSO MENU</p><h2>Feito com técnica.<br/><em>Finalizado com tempo.</em></h2></div><p>Sem pressa, sem atalhos.<br/>Só o cuidado que você merece.</p></div><div className="service-list">{services.map((item, i) => <article className="service" key={item.name} data-reveal><span className="service__index">0{i + 1}</span><div className="service__main"><h3>{item.name}</h3><p>{item.time}</p></div><span className="service__price">R$ {item.price.toFixed(2).replace(".", ",")}</span><a href="#agendar" aria-label={`Agendar ${item.name}`}>↗</a></article>)}</div></section>

    <section className="gallery section" id="equipe"><div className="section-head" data-reveal><div><p className="eyebrow"><span/> A NOSSA CASA</p><h2>Uma boa conversa.<br/><em>Um corte impecável.</em></h2></div><p>Profissionais que entendem<br/>que cada detalhe importa.</p></div><div className="gallery__grid">{photos.map((photo, i) => <figure className={`gallery__item gallery__item--${i + 1}`} key={photo.src} data-reveal><Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 700px) 90vw, 40vw"/><figcaption><span>0{i + 1}</span>{photo.label}</figcaption></figure>)}</div><div className="team-note" data-reveal><div className="team-note__mark">C.</div><div><p className="eyebrow">QUEM CUIDA DE VOCÊ</p><h3>Experiência que se percebe.<br/><em>Talento que se confia.</em></h3></div><p>Eduardo Souza. Técnica e cuidado em cada atendimento.</p></div></section>

    <section className="booking section" id="agendar"><div className="booking__intro" data-reveal><p className="eyebrow"><span/> SEU PRÓXIMO HORÁRIO</p><h2>Seu tempo.<br/><em>Bem aproveitado.</em></h2><p>Escolha o serviço, encontre seu barbeiro e reserve o melhor horário. O resto deixa com a gente.</p><div className="booking__hours"><span>HORÁRIO DE ATENDIMENTO</span><strong>SEG – SÁB <i/> 09h às 20h</strong></div></div><form className="booking-card" onSubmit={submitBooking} data-reveal>
      <div className="booking-card__head"><span>RESERVA ONLINE</span><span>01 — 04</span></div>
      <fieldset><legend><span>01</span> Escolha o serviço</legend><div className="choice-grid">{services.map((s, i) => <button type="button" key={s.name} className={service === i ? "choice is-selected" : "choice"} onClick={() => setService(i)}><span>{s.name}</span><small>R$ {s.price.toFixed(2).replace(".", ",")} · {s.time}</small><i>{service === i ? "✓" : ""}</i></button>)}</div></fieldset>
      <div className="booking-card__row"><label>SEU BARBEIRO<select value={barber} onChange={(e) => setBarber(e.target.value)}>{barbers.map((b) => <option key={b}>{b}</option>)}</select></label><label>DATA<input type="date" value={date} min={localToday} onChange={(e) => setDate(e.target.value)} required/></label></div>
      <fieldset><legend><span>02</span> Selecione o horário</legend><div className="slots">{slots.map((s) => <button type="button" key={s} className={slot === s ? "slot is-selected" : "slot"} onClick={() => setSlot(s)}>{s}</button>)}</div>{!slot && <small className="field-hint">Escolha um horário disponível.</small>}</fieldset>
      <label className="customer">SEU NOME<input type="text" placeholder="Como podemos chamar você?" required/></label>
      <button className="button button--gold booking-submit" type="submit" disabled={!slot}>Confirmar reserva <span>↗</span></button>
      {confirmed && <p className="booking-success" role="status">Seu horário ficou selecionado: {services[service].name.toLowerCase()} com {barber}, às {slot}. A confirmação final do agendamento é feita com a equipe Continental.</p>}
      <p className="booking-card__foot">Seus dados são usados apenas para organizar seu atendimento.</p>
    </form></section>

    <section className="visit section" id="visite" data-reveal><div className="visit__intro"><p className="eyebrow"><span/> ENCONTRE A CONTINENTAL</p><h2>A gente te<br/><em>espera em Ibaté.</em></h2><p className="visit__note">Seu próximo corte começa com uma visita.<br className="desktop-only"/> Chegue, relaxe e aproveite o café por nossa conta.</p></div><div className="visit__details"><p><small>ONDE ESTAMOS</small><strong>Rua Araraquara, 353</strong><span>Ibaté / São Paulo</span></p><p><small>QUANDO VISITAR</small><strong>Segunda a sábado</strong><span>Das 09h às 20h</span></p><a className="button button--gold visit__map-button" href="https://maps.google.com/?q=Rua+Araraquara,+353,+Ibat%C3%A9,+SP" target="_blank" rel="noreferrer">Como chegar <span>↗</span></a></div></section>

    <footer className="footer"><Brand footer/><p>Estilo, atitude e cuidado<br/>em cada detalhe.</p><address></address><div className="footer__right"><a href="#inicio">Voltar ao início ↑</a><span>© {new Date().getFullYear()} Continental Barbearia</span></div></footer>
  </main>;
}
