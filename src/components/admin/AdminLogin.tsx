"use client";

import { FormEvent, useLayoutEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function AdminLogin() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const selection = useRef<{ start: number | null; end: number | null; direction: "forward" | "backward" | "none" | null } | null>(null);

  useLayoutEffect(() => {
    const input = passwordInput.current;
    if (!input || !selection.current) return;
    const { start, end, direction } = selection.current;
    input.focus({ preventScroll: true });
    if (start !== null && end !== null) input.setSelectionRange(start, end, direction ?? "none");
    selection.current = null;
  }, [visible]);

  function togglePassword() {
    const input = passwordInput.current;
    if (input) selection.current = { start: input.selectionStart, end: input.selectionEnd, direction: input.selectionDirection };
    setVisible(value => !value);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: form.get("email"), password: form.get("password") }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Falha ao entrar.");
      router.replace("/admin");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao entrar.");
    } finally {
      setLoading(false);
    }
  }

  return <form onSubmit={submit} className="w-full max-w-md space-y-5 rounded-3xl border border-white/10 bg-white/[0.03] p-8">
    <div><p className="text-sm uppercase tracking-[0.3em] text-[#D6A84F]">CrisOn Admin</p><h1 className="mt-3 font-serif text-4xl">Acessar painel</h1></div>
    <input required type="email" name="email" aria-label="E-mail" autoComplete="username" placeholder="E-mail" className="admin-input" />
    <div className="relative">
      <input ref={passwordInput} id="login-password" required type={visible ? "text" : "password"} name="password" aria-label="Senha" autoComplete="current-password" placeholder="Senha" className="admin-input login-password" />
      <button type="button" aria-label={visible ? "Ocultar senha" : "Mostrar senha"} aria-controls="login-password" aria-pressed={visible} onMouseDown={event => event.preventDefault()} onClick={togglePassword} className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-white/60 hover:bg-white/5 hover:text-[#D6A84F] focus-visible:outline-2 focus-visible:outline-[#D6A84F]">
        {visible ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    </div>
    {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    <button disabled={loading} className="w-full rounded-xl bg-[#D6A84F] px-5 py-4 font-bold text-black disabled:opacity-60">{loading ? "Entrando..." : "Entrar"}</button>
    <Link href="/admin/forgot-password" className="block text-center text-sm text-[#D6A84F]">Esqueci minha senha</Link>
  </form>;
}
