"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { hasSupabaseConfig } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/client";

export default function AdminLoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const formData = new FormData(event.currentTarget);
    try {
      const supabase = createClient();
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: String(formData.get("email") ?? ""),
        password: String(formData.get("password") ?? ""),
      });
      if (authError) {
        setError("Não foi possível entrar. Confira o e-mail e a senha.");
        return;
      }
      router.replace("/admin");
      router.refresh();
    } catch {
      setError("Configure o projeto Supabase antes de acessar o painel.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="admin-shell"><section className="admin-login"><Link className="admin-brand" href="/"><strong>C.</strong><span>CONTINENTAL<small>PAINEL ADMINISTRATIVO</small></span></Link><div className="admin-heading" style={{ marginTop: 35 }}><p className="eyebrow">ACESSO RESTRITO</p><h1>Entrar</h1><p>Use a conta administrativa da barbearia.</p></div>{!hasSupabaseConfig() ? <p className="admin-notice">O banco ainda não está conectado. Configure as variáveis do Supabase seguindo o README.</p> : <form onSubmit={signIn}><label>E-MAIL<input name="email" type="email" autoComplete="username" required/></label><label>SENHA<input name="password" type="password" autoComplete="current-password" required/></label>{error && <p className="admin-login__error" role="alert">{error}</p>}<button className="admin-button" type="submit" disabled={busy}>{busy ? "Entrando..." : "Entrar no painel"}</button></form>}</section></main>;
}
