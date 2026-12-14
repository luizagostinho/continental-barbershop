"use client";

import { useEffect, useRef, useState } from "react";

type TurnstileOptions = {
  sitekey: string;
  action: string;
  theme: "light" | "dark" | "auto";
  size: "normal" | "compact" | "flexible";
  callback: (token: string) => void;
  "error-callback": () => void;
  "expired-callback": () => void;
  "timeout-callback": () => void;
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<void> | undefined;

function loadTurnstileScript() {
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.turnstile = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Turnstile script failed to load"));
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function TurnstileWidget({
  onToken,
  resetVersion,
}: {
  onToken: (token: string | null) => void;
  resetVersion: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (!siteKey || !containerRef.current) return;
    let active = true;

    void loadTurnstileScript().then(() => {
      if (!active || !containerRef.current) return;
      if (!window.turnstile) {
        onToken(null);
        setLoadFailed(true);
        return;
      }
      setLoadFailed(false);
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action: "booking",
        theme: "light",
        size: "flexible",
        callback: (token) => active && onToken(token),
        "error-callback": () => {
          if (!active) return;
          onToken(null);
          setLoadFailed(true);
        },
        "expired-callback": () => active && onToken(null),
        "timeout-callback": () => active && onToken(null),
      });
    }).catch(() => {
      if (active) {
        onToken(null);
        setLoadFailed(true);
      }
    });

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [onToken, siteKey]);

  useEffect(() => {
    if (!siteKey || !widgetIdRef.current || !window.turnstile) return;
    onToken(null);
    window.turnstile.reset(widgetIdRef.current);
  }, [onToken, resetVersion, siteKey]);

  if (!siteKey) {
    return <p className="booking-error" role="status">A verificação de segurança ainda não está configurada.</p>;
  }

  return <div className="turnstile-field" aria-label="Verificação de segurança">
    <div ref={containerRef} />
    {loadFailed && <p className="booking-error" role="status">Não foi possível carregar a verificação. Atualize a página e tente novamente.</p>}
  </div>;
}
