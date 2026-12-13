"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Pencil, Plus, Star, Trash2 } from "lucide-react";
import { motion } from "framer-motion";
import { ImageUpload } from "./ImageUpload";
import type { ImageUploadHandle } from "./ImageUpload";
import { useRouter } from "next/navigation";
import { ADMIN_PROPERTY_FILTERS, FEATURED_ORDER_DESCRIPTION, isPublicProperty, PROPERTY_STATUSES, PROPERTY_TYPES, publicationError } from "@/lib/property-rules";
import type { AdminPropertyFilter } from "@/lib/property-rules";

type Property = {
  id: string; title: string; description: string; price: number; type: string; category: string; city: string; neighborhood: string;
  imageUrl: string; imageUrls: string[]; featured: boolean; status: string; publicationStatus: string; updatedAt: string;
};
const initialForm = { title: "", description: "", price: "", type: "Casa", category: "Médio Padrão", city: "", neighborhood: "", imageUrl: "", imageUrls: [] as string[], featured: false, status: "Disponível", publicationStatus: "Rascunho" };
function errorMessage(cause: unknown) {
  if (cause instanceof DOMException && ["TimeoutError", "AbortError"].includes(cause.name)) return "O servidor demorou para confirmar. Confira a listagem antes de tentar novamente; seus dados foram preservados.";
  if (cause instanceof TypeError) return "Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.";
  return cause instanceof Error ? cause.message : "Não foi possível concluir a operação.";
}
/** Digits only, without leading zeros: the form keeps the price as whole reais. */
function priceDigits(value: string) { return value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 10); }
function formatPrice(digits: string) { return digits ? Number(digits).toLocaleString("pt-BR") : ""; }
const PUBLISH_BLOCKED = "A disponibilidade precisa estar como “Disponível” para publicar. Reservados, vendidos e alugados ficam fora do site.";
function formProblems(form: { title: string; description: string; price: string; city: string; neighborhood: string; status: string }, publicationStatus: string, hasPhotos: boolean, previous?: { publicationStatus: string }) {
  const problems: string[] = [];
  if (!form.title.trim()) problems.push("preencha o título");
  if (!form.description.trim()) problems.push("preencha a descrição");
  const price = Number(form.price);
  if (!form.price) problems.push("informe o preço");
  else if (!Number.isInteger(price) || price < 1 || price > 2_000_000_000) problems.push("informe um preço entre R$ 1 e R$ 2.000.000.000");
  if (!form.city.trim()) problems.push("preencha a cidade");
  if (!form.neighborhood.trim()) problems.push("preencha o bairro");
  if (!hasPhotos) problems.push("adicione pelo menos uma foto");
  // Same rule as the API: only a property becoming published must be available.
  if (publicationError({ status: form.status, publicationStatus }, previous)) problems.push("mude a disponibilidade para “Disponível” (imóveis reservados, vendidos e alugados não podem ser publicados)");
  return problems;
}
async function mutation(url: string, method: string, body?: unknown) {
  const response = await fetch(url, { method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30000) });
  let data; try { data = await response.json(); } catch { throw new Error("O servidor não conseguiu confirmar a operação. Consulte a listagem antes de tentar novamente."); }
  if (!response.ok) throw new Error(response.status === 401 ? "Sua sessão expirou. Entre novamente em outra aba para preservar o formulário." : data.message || "Confira os dados e tente novamente.");
  return data;
}

export function AdminProperties({ mode, savedId }: { mode: "create" | "list"; savedId?: string }) {
  const router = useRouter();
  const [properties, setProperties] = useState<Property[]>([]);
  const [form, setForm] = useState(initialForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [listLoading, setListLoading] = useState(mode === "list");
  const [listError, setListError] = useState("");
  const [filter, setFilter] = useState<AdminPropertyFilter>("Todos");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1, page: 1 });
  const [revision, setRevision] = useState(0);
  const [imagesBusy, setImagesBusy] = useState(false);
  const [imageVersion, setImageVersion] = useState(0);
  const announcedSaved = useRef(false);
  const uploader = useRef<ImageUploadHandle | null>(null);
  const alertBox = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) alertBox.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [error]);
  const changeImages = useCallback((urls: string[]) => setForm(previous => ({ ...previous, imageUrls: urls, imageUrl: urls[0] || "" })), []);

  useEffect(() => {
    if (mode !== "list") return;
    const controller = new AbortController();
    fetch(`/api/admin/properties?page=${page}&pageSize=20&filtro=${encodeURIComponent(filter)}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) }).then(async response => {
      if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(response.status === 401 ? "Sua sessão expirou. Entre novamente para consultar os imóveis." : data.message || "Não foi possível carregar os imóveis."); }
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error("O servidor retornou uma listagem inválida.");
      if (!controller.signal.aborted) {
        setProperties(data); setListError("");
        if (savedId && !announcedSaved.current && data.some((property: Property) => property.id === savedId)) { announcedSaved.current = true; setNotice("Imóvel cadastrado com sucesso."); }
        setPagination({ total: Number(response.headers.get("X-Total-Count")), totalPages: Number(response.headers.get("X-Total-Pages")) || 1, page: Number(response.headers.get("X-Page")) || 1 });
      }
    }).catch(cause => { if (!controller.signal.aborted) setListError(errorMessage(cause)); }).finally(() => { if (!controller.signal.aborted) setListLoading(false); });
    return () => controller.abort();
  }, [mode, page, filter, revision, savedId]);

  function refreshList() { setListLoading(true); setRevision(value => value + 1); router.refresh(); }
  function resetForm() { setEditingId(null); setForm(initialForm); setImagesBusy(false); setImageVersion(value => value + 1); }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (loading) return;
    if (imagesBusy) { setError("Aguarde o envio das fotos terminar antes de salvar."); return; }
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const publicationStatus = submitter instanceof HTMLButtonElement && submitter.value ? submitter.value : form.publicationStatus;
    const problems = formProblems(form, publicationStatus, Boolean(form.imageUrl || uploader.current?.hasPending()), editingId ? { publicationStatus: form.publicationStatus } : undefined);
    if (problems.length) { setNotice(""); setError(`Não foi possível ${publicationStatus === "Publicado" ? "publicar" : "salvar"}: ${problems.join("; ")}.`); return; }
    setLoading(true); setError(""); setNotice("");
    try {
      let images = { imageUrl: form.imageUrl, imageUrls: form.imageUrls };
      if (uploader.current?.hasPending()) {
        const urls = await uploader.current.flush();
        if (!urls) throw new Error("Algumas fotos não foram enviadas. Tente reenviar ou remova as fotos com falha antes de salvar.");
        images = { imageUrl: urls[0] || "", imageUrls: urls };
      }
      if (!images.imageUrl) throw new Error("Adicione pelo menos uma foto antes de salvar.");
      const data = await mutation(editingId ? `/api/properties/${editingId}` : "/api/properties", editingId ? "PATCH" : "POST", { ...form, ...images, publicationStatus });
      if (!data.id) throw new Error("O servidor não confirmou o identificador do imóvel. Consulte a listagem antes de tentar novamente.");
      if (mode === "create") {
        router.push(`/admin/imoveis?salvo=${encodeURIComponent(data.id)}`); router.refresh();
      } else {
        resetForm(); setNotice("Imóvel atualizado com sucesso."); refreshList();
      }
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }
  function edit(property: Property) {
    setEditingId(property.id); setError(""); setNotice(""); setImagesBusy(false);
    setForm({ title: property.title, description: property.description, price: String(property.price), type: property.type, category: property.category, city: property.city, neighborhood: property.neighborhood, imageUrl: property.imageUrl, imageUrls: property.imageUrls?.length ? property.imageUrls : [property.imageUrl], status: property.status, publicationStatus: property.publicationStatus, featured: property.featured });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function quickUpdate(property: Property, change: { featured?: boolean; publicationStatus?: string }) {
    if (loading) return; setLoading(true); setError(""); setNotice("");
    try {
      await mutation(`/api/properties/${property.id}`, "PATCH", change);
      setNotice(change.featured !== undefined ? change.featured ? "Imóvel marcado como destaque." : "Destaque removido." : change.publicationStatus === "Publicado" ? "Imóvel publicado com sucesso." : "Imóvel despublicado com sucesso.");
      refreshList();
    } catch (cause) { setError(errorMessage(cause)); } finally { setLoading(false); }
  }
  async function remove(id: string) {
    if (loading || !confirm("Deseja excluir este imóvel?")) return;
    setLoading(true); setError(""); setNotice("");
    try { await mutation(`/api/properties/${id}`, "DELETE"); setNotice("Imóvel excluído com sucesso."); refreshList(); }
    catch (cause) { setError(errorMessage(cause)); } finally { setLoading(false); }
  }
  const outline = "min-h-11 rounded-xl border border-white/20 px-5 py-3 text-sm text-white/80 transition hover:border-[#D6A84F] hover:text-[#D6A84F] disabled:opacity-40";
  const submitClass = "min-h-11 rounded-xl bg-[#D6A84F] px-5 py-4 font-bold text-black transition hover:bg-white disabled:cursor-wait disabled:opacity-50";
  return <section className="space-y-8">
    {notice && <p role="status" className="rounded-xl border border-green-500/20 bg-green-500/5 p-3 text-sm text-green-300">{notice}</p>}
    {error && <p ref={alertBox} role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}{/sess[aã]o/i.test(error) && <> <a href="/admin/login" target="_blank" rel="noopener" className="underline">Abrir login em outra aba</a></>}</p>}
    {(mode === "create" || editingId) && <motion.form noValidate onSubmit={save} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="max-w-3xl rounded-2xl border border-white/10 bg-white/[0.02] p-5 sm:p-8">
      <div className="mb-6 flex items-center gap-3"><Plus className="text-[#D6A84F]" /><h2 className="font-serif text-3xl">{editingId ? "Editar imóvel" : "Novo imóvel"}</h2></div>
      <p className="mb-6 text-sm text-white/60">Publicação: <strong className="text-[#D6A84F]">{form.publicationStatus}</strong>. Somente imóveis publicados e disponíveis aparecem no site.</p>
      <div className="space-y-4">
        <input required maxLength={120} aria-label="Título do imóvel" placeholder="Título do imóvel" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} className="admin-input" />
        <textarea required maxLength={3000} aria-label="Descrição" placeholder="Descrição" value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} className="admin-input min-h-28 resize-none" />
        <div className="relative"><span aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/50">R$</span><input required type="text" inputMode="numeric" autoComplete="off" aria-label="Preço" placeholder="Preço" value={formatPrice(form.price)} onChange={event => setForm({ ...form, price: priceDigits(event.target.value) })} className="admin-input pl-12" /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <select aria-label="Tipo de imóvel" value={form.type} onChange={event => setForm({ ...form, type: event.target.value })} className="admin-input">{PROPERTY_TYPES.map(type => <option key={type}>{type}</option>)}</select>
          <select aria-label="Categoria" value={form.category} onChange={event => setForm({ ...form, category: event.target.value })} className="admin-input">{["Minha Casa Minha Vida", "Médio Padrão", "Alto Padrão", "Terreno", "Fazenda"].map(category => <option key={category}>{category}</option>)}</select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <input required maxLength={100} aria-label="Cidade" placeholder="Cidade" value={form.city} onChange={event => setForm({ ...form, city: event.target.value })} className="admin-input" />
          <input required maxLength={100} aria-label="Bairro" placeholder="Bairro" value={form.neighborhood} onChange={event => setForm({ ...form, neighborhood: event.target.value })} className="admin-input" />
        </div>
        <ImageUpload key={`${editingId || "new"}-${imageVersion}`} initialUrls={form.imageUrls} onChange={changeImages} onBusyChange={setImagesBusy} uploaderRef={uploader} />
        <label className="block space-y-2 text-sm text-white/70"><span>Disponibilidade</span><select aria-label="Disponibilidade" value={form.status} onChange={event => setForm({ ...form, status: event.target.value })} className="admin-input">{PROPERTY_STATUSES.map(status => <option key={status}>{status}</option>)}</select></label>
        <div className="rounded-xl border border-[#D6A84F]/20 bg-[#D6A84F]/5 p-4">
          <label className="flex min-h-11 items-center gap-3 text-sm text-white/90"><input type="checkbox" checked={form.featured} onChange={event => setForm({ ...form, featured: event.target.checked })} className="h-4 w-4 accent-[#D6A84F]" />Imóvel em destaque</label>
          <p className="mt-1 text-sm text-white/60">Exibir este imóvel na seção de oportunidades selecionadas da página inicial.</p>
          <p className="mt-3 text-xs leading-5 text-white/45">{FEATURED_ORDER_DESCRIPTION}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {editingId ? <button type="submit" disabled={loading || imagesBusy} className={submitClass}>{loading ? "Salvando..." : "Atualizar imóvel"}</button> : <button type="submit" value="Rascunho" disabled={loading || imagesBusy} className={outline}>Salvar rascunho</button>}
          {form.publicationStatus === "Publicado" ? <button type="submit" value="Despublicado" disabled={loading || imagesBusy} className={outline}>Despublicar imóvel</button> : <button type="submit" value="Publicado" disabled={loading || imagesBusy} className={submitClass}>Publicar imóvel</button>}
        </div>
        {form.status !== "Disponível" && <p className="text-xs text-amber-200">{PUBLISH_BLOCKED}</p>}
        {editingId && <button type="button" onClick={() => { resetForm(); setError(""); }} disabled={loading} className={`${outline} w-full`}>Cancelar edição</button>}
      </div>
    </motion.form>}
    {mode === "list" && <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <label className="block max-w-xs flex-1 space-y-2 text-sm text-white/70"><span>Filtrar imóveis cadastrados</span><select aria-label="Filtrar imóveis cadastrados" value={filter} onChange={event => { setListLoading(true); setFilter(event.target.value as AdminPropertyFilter); setPage(1); }} className="admin-input">{ADMIN_PROPERTY_FILTERS.map(value => <option key={value}>{value}</option>)}</select></label>
        <a href="/admin/novo-imovel" className="rounded-full bg-[#D6A84F] px-5 py-3 text-sm font-semibold text-black">Novo imóvel</a>
      </div>
      <p className="text-xs leading-5 text-white/45">Publicação e disponibilidade são independentes. “Publicados” inclui reservados, vendidos e alugados, que permanecem ocultos no site. {FEATURED_ORDER_DESCRIPTION}</p>
      {listLoading && <p role="status" className="rounded-xl border border-white/10 p-6 text-white/50">Carregando imóveis...</p>}
      {listError && <p role="alert" className="rounded-xl border border-red-500/20 p-4 text-red-300">{listError} <button type="button" onClick={refreshList} className="underline">Tentar novamente</button></p>}
      {!listLoading && !listError && <p role="status" className="text-sm text-white/60">{pagination.total} {pagination.total === 1 ? "imóvel encontrado" : "imóveis encontrados"}</p>}
      {!listLoading && !listError && properties.map((property, index) => <motion.div data-admin-property-id={property.id} key={property.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.03, 0.3) }} className="grid gap-4 rounded-2xl border border-white/10 bg-black/40 p-4 md:grid-cols-[120px_1fr]">
        <div className="h-28 rounded-xl bg-cover bg-center" style={{ backgroundImage: `url(${property.imageUrl})` }} />
        <div className="min-w-0 space-y-3">
          <div><p className="text-xs uppercase tracking-widest text-[#D6A84F]">{property.category}</p><h3 className="mt-1 break-words text-xl font-semibold">{property.title}</h3><p className="mt-2 text-sm text-white/50">{property.city} — {property.neighborhood}</p><p className="mt-2 font-bold text-[#D6A84F]">R$ {property.price.toLocaleString("pt-BR")}</p></div>
          <div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full border border-white/15 px-3 py-1">{property.publicationStatus}</span><span className="rounded-full border border-white/15 px-3 py-1">{property.status}</span>{property.featured && <span className="flex items-center gap-1 rounded-full bg-[#D6A84F]/10 px-3 py-1 text-[#D6A84F]"><Star size={12} />Destaque</span>}<span className={isPublicProperty(property) ? "text-green-300" : "text-white/40"}>{isPublicProperty(property) ? "Visível no site" : "Fora do site"}</span></div>
          <p className="text-xs text-white/40">Atualizado em <time dateTime={property.updatedAt}>{new Date(property.updatedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}</time></p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => edit(property)} disabled={loading} aria-label="Editar imóvel" className={outline}><Pencil size={17} /></button>
            <button type="button" onClick={() => quickUpdate(property, { publicationStatus: property.publicationStatus === "Publicado" ? "Despublicado" : "Publicado" })} disabled={loading} className={outline}>{property.publicationStatus === "Publicado" ? "Despublicar imóvel" : "Publicar imóvel"}</button>
            <button type="button" onClick={() => quickUpdate(property, { featured: !property.featured })} disabled={loading} className={outline}>{property.featured ? "Remover destaque" : "Marcar destaque"}</button>
            <button type="button" onClick={() => remove(property.id)} disabled={loading} aria-label="Excluir imóvel" className={`${outline} text-red-300`}><Trash2 size={17} /></button>
          </div>
        </div>
      </motion.div>)}
      {!listLoading && !listError && properties.length === 0 && <p className="rounded-xl border border-white/10 p-6 text-white/50">Nenhum imóvel encontrado neste filtro.</p>}
      {pagination.totalPages > 1 && <nav aria-label="Páginas dos imóveis cadastrados" className="flex flex-wrap items-center justify-center gap-3 text-sm">
        <button type="button" disabled={listLoading || pagination.page <= 1} onClick={() => { setListLoading(true); setPage(pagination.page - 1); }} className={outline}>Página anterior</button><span>Página {pagination.page} de {pagination.totalPages}</span><button type="button" disabled={listLoading || pagination.page >= pagination.totalPages} onClick={() => { setListLoading(true); setPage(pagination.page + 1); }} className={outline}>Próxima página</button>
      </nav>}
    </div>}
  </section>;
}
