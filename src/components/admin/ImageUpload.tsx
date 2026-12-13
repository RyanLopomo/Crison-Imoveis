"use client";

/* Local object-URL previews must not pass through the Next image optimizer. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";
import { ArrowLeft, ArrowRight, Check, ImagePlus, RotateCcw, Star, Trash2, UploadCloud, X } from "lucide-react";
import { IMAGE_ACCEPT, imageFileError, MAX_PROPERTY_IMAGES } from "@/lib/image-policy";

type Row = { id: string; name: string; preview: string; url?: string; file?: File; hash?: string; status: "ready" | "uploading" | "done" | "error"; progress: number; error?: string };
/** Sends photos still waiting for upload; resolves to the final URLs, or null if any photo could not be sent. */
export type ImageUploadHandle = { flush: () => Promise<string[] | null>; hasPending: () => boolean };
type Props = { initialUrls: string[]; onChange: (urls: string[]) => void; onBusyChange: (busy: boolean) => void; uploaderRef?: Ref<ImageUploadHandle> };

export function ImageUpload({ initialUrls, onChange, onBusyChange, uploaderRef }: Props) {
  const [rows, setRows] = useState<Row[]>(() => initialUrls.map((url, i) => ({ id: `existing-${i}`, name: `Foto ${i + 1}`, preview: url, url, status: "done", progress: 100 })));
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const current = useRef(rows);
  const input = useRef<HTMLInputElement>(null);
  const requests = useRef(new Map<string, XMLHttpRequest>());
  const previews = useRef(new Set<string>());
  const alive = useRef(true);
  const additions = useRef(Promise.resolve());
  const sending = useRef<Promise<void> | null>(null);

  function commit(next: Row[]) {
    if (!alive.current) return;
    current.current = next;
    setRows(next);
    onChange(next.filter(row => row.status === "done" && row.url).map(row => row.url!));
    onBusyChange(next.some(row => row.status === "uploading"));
  }
  function update(id: string, changes: Partial<Row>) { commit(current.current.map(row => row.id === id ? { ...row, ...changes } : row)); }

  async function add(files: File[]) {
    if (!alive.current) return;
    setChecking(true);
    onBusyChange(true);
    setMessage("");
    const warnings: string[] = [];
    for (const file of files) {
      if (!alive.current) break;
      if (current.current.length >= MAX_PROPERTY_IMAGES) { warnings.push(`Use no máximo ${MAX_PROPERTY_IMAGES} fotos por imóvel.`); break; }
      const error = imageFileError(file);
      if (error) { warnings.push(`${file.name}: ${error}`); continue; }
      try {
        const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
        if (!alive.current) break;
        if (current.current.some(row => row.hash === hash)) { warnings.push(`${file.name}: Esta imagem já foi adicionada.`); continue; }
        const preview = URL.createObjectURL(file); previews.current.add(preview);
        commit([...current.current, { id: crypto.randomUUID(), name: file.name, file, hash, preview, status: "ready", progress: 0 }]);
      } catch { warnings.push(`${file.name}: Não foi possível ler esta imagem. Selecione novamente.`); }
    }
    if (alive.current) { setChecking(false); setMessage(warnings.join(" ")); onBusyChange(current.current.some(row => row.status === "uploading")); }
  }
  function enqueue(files: File[]) { additions.current = additions.current.then(() => add(files)); }

  useEffect(() => {
    alive.current = true;
    const activeRequests = requests.current;
    const objectUrls = previews.current;
    function paste(event: ClipboardEvent) {
      const target = event.target;
      if (target instanceof Element && target.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]')) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith("image/") || /\.(jpe?g|png|webp|avif|heic|heif|bmp)$/i.test(file.name));
      if (!files.length) return;
      event.preventDefault();
      enqueue(files);
    }
    document.addEventListener("paste", paste);
    return () => {
      alive.current = false;
      document.removeEventListener("paste", paste);
      for (const request of activeRequests.values()) request.abort();
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
    // Callbacks use functional parent updates; this component is remounted when switching property.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function send(row: Row): Promise<void> {
    return new Promise(resolve => {
      if (!row.file || !alive.current) { resolve(); return; }
      const request = new XMLHttpRequest();
      requests.current.set(row.id, request);
      update(row.id, { status: "uploading", progress: 0, error: undefined });
      request.open("POST", "/api/admin/upload"); request.timeout = 60000;
      request.upload.onprogress = event => { if (event.lengthComputable) update(row.id, { progress: Math.round(event.loaded / event.total * 100) }); };
      const finish = (changes: Partial<Row>) => { requests.current.delete(row.id); update(row.id, changes); resolve(); };
      request.onload = () => {
        let data: { url?: string; message?: string } = {};
        try { data = JSON.parse(request.responseText); } catch { /* Hosting errors may be plain text. */ }
        if (request.status >= 200 && request.status < 300 && data.url) finish({ status: "done", url: data.url, progress: 100 });
        else finish({ status: "error", error: request.status === 401 ? "Sua sessão expirou. Entre novamente em outra aba e tente de novo." : request.status === 413 ? "A imagem ultrapassa o tamanho permitido de 4 MB." : data.message || "Não foi possível enviar esta imagem. Tente novamente." });
      };
      request.onerror = () => finish({ status: "error", error: "Não foi possível conectar ao servidor. Verifique a conexão e tente novamente." });
      request.ontimeout = () => finish({ status: "error", error: "O envio excedeu o tempo limite. Tente novamente." });
      request.onabort = () => finish({ status: "error", error: "Envio cancelado. Você pode tentar novamente." });
      const form = new FormData(); form.append("file", row.file); request.send(form);
    });
  }
  function sendReady(): Promise<void> {
    if (sending.current) return sending.current;
    const run = async () => {
      const pending = current.current.filter(row => row.status === "ready");
      let index = 0;
      const worker = async () => { while (index < pending.length && alive.current) { const row = pending[index++]; if (current.current.some(item => item.id === row.id && item.status === "ready")) await send(row); } };
      await Promise.all([worker(), worker()]);
    };
    sending.current = run().finally(() => { sending.current = null; });
    return sending.current;
  }
  async function flush() {
    await additions.current;
    await sendReady();
    while (requests.current.size && alive.current) await new Promise(resolve => setTimeout(resolve, 100));
    if (current.current.some(row => row.status !== "done")) return null;
    return current.current.map(row => row.url!);
  }
  useImperativeHandle(uploaderRef, () => ({ flush, hasPending: () => current.current.some(row => row.status === "ready") }));
  function remove(row: Row) {
    requests.current.get(row.id)?.abort();
    commit(current.current.filter(item => item.id !== row.id));
    if (previews.current.delete(row.preview)) URL.revokeObjectURL(row.preview);
  }
  function move(index: number, destination: number) {
    const next = [...current.current]; const [row] = next.splice(index, 1); next.splice(destination, 0, row); commit(next);
  }
  const ready = rows.filter(row => row.status === "ready").length;
  const uploading = rows.some(row => row.status === "uploading");
  const completed = rows.filter(row => row.status === "done").length;
  const principal = rows.find(row => row.status !== "error")?.id;
  const actionClass = "flex h-11 min-w-11 items-center justify-center rounded-lg border border-white/15 px-2 text-white/70 hover:border-[#D6A84F] hover:text-[#D6A84F] focus-visible:outline-2 focus-visible:outline-[#D6A84F] disabled:opacity-30";

  return <section aria-label="Fotos do imóvel" className="space-y-4">
    <div tabIndex={0} role="group" aria-label="Adicionar fotos" aria-describedby="upload-help" onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false); }} onDrop={event => { event.preventDefault(); setDragging(false); enqueue(Array.from(event.dataTransfer.files)); }} className={`rounded-2xl border border-dashed p-6 text-center outline-none transition focus-visible:ring-2 focus-visible:ring-[#D6A84F] ${dragging ? "border-[#D6A84F] bg-[#D6A84F]/10" : "border-white/20 bg-black/20"}`}>
      <ImagePlus className="mx-auto mb-3 text-[#D6A84F]" size={28} aria-hidden="true" />
      <h3 className="text-lg font-semibold">Adicionar fotos</h3>
      <p id="upload-help" className="mx-auto mt-2 max-w-sm text-sm leading-6 text-white/60">Arraste suas imagens, cole com Ctrl+V ou selecione os arquivos.</p>
      <button type="button" onClick={() => input.current?.click()} className="mt-4 min-h-11 rounded-full border border-[#D6A84F]/50 px-5 py-2 text-sm text-[#D6A84F] hover:bg-[#D6A84F]/10 focus-visible:outline-2 focus-visible:outline-[#D6A84F]">Selecionar arquivos</button>
      <input ref={input} aria-label="Selecionar fotos" type="file" multiple accept={IMAGE_ACCEPT} tabIndex={-1} className="sr-only" onChange={event => { enqueue(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      <p className="mt-3 text-xs leading-5 text-white/40">JPG, JPEG, PNG, WebP ou AVIF · até 4 MB cada · até 20 fotos<br />No Mac, use Cmd+V. As fotos pendentes são enviadas ao salvar ou publicar.</p>
    </div>
    {message && <p role="alert" className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-200">{message}</p>}
    <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 text-sm text-white/60">
      <span>{checking ? "Preparando prévias..." : `${completed} ${completed === 1 ? "foto concluída" : "fotos concluídas"} · ${rows.length}/20`}</span>
      {ready > 0 && <button type="button" disabled={uploading} onClick={sendReady} className="flex min-h-11 items-center gap-2 rounded-full bg-[#D6A84F] px-5 py-2 font-semibold text-black disabled:opacity-50"><UploadCloud size={18} />Enviar fotos ({ready})</button>}
    </div>
    {rows.length > 0 && <ol className="grid gap-3 sm:grid-cols-2">
      {rows.map((row, index) => <li key={row.id} data-upload-status={row.status} className="min-w-0 overflow-hidden rounded-xl border border-white/10 bg-black/30">
        <div className="relative h-36 bg-white/5">
          <img src={row.preview} alt={`Prévia de ${row.name}`} className="h-full w-full object-cover" loading="lazy" />
          {row.id === principal && <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/80 px-3 py-1 text-xs text-[#D6A84F]"><Star size={12} />Principal</span>}
        </div>
        <div className="space-y-2 p-3">
          <p title={row.name} className="truncate text-sm text-white/80">{row.name}</p>
          <p className={`flex items-center gap-1 text-xs ${row.status === "error" ? "text-red-300" : row.status === "done" ? "text-green-300" : "text-white/50"}`}>{row.status === "done" ? <><Check size={14} />Concluída</> : row.status === "ready" ? "Pronta para enviar" : row.status === "uploading" ? row.progress === 100 ? "Processando imagem..." : `Enviando ${row.progress}%` : row.error}</p>
          {row.status === "uploading" && <progress aria-label={`Progresso de ${row.name}`} max={100} value={row.progress} className="h-1 w-full accent-[#D6A84F]" />}
          <div className="flex flex-wrap gap-1">
            {row.id !== principal && row.status !== "error" && <button type="button" title="Usar como principal" aria-label={`Usar ${row.name} como principal`} className={actionClass} onClick={() => move(index, 0)}><Star size={16} /></button>}
            <button type="button" title="Mover antes" aria-label={`Mover ${row.name} antes`} disabled={index === 0} className={actionClass} onClick={() => move(index, index - 1)}><ArrowLeft size={16} /></button>
            <button type="button" title="Mover depois" aria-label={`Mover ${row.name} depois`} disabled={index === rows.length - 1} className={actionClass} onClick={() => move(index, index + 1)}><ArrowRight size={16} /></button>
            {row.status === "error" && <button type="button" aria-label={`Tentar novamente ${row.name}`} disabled={uploading} className={actionClass} onClick={() => send(row)}><RotateCcw size={16} /></button>}
            {row.status === "uploading" && <button type="button" aria-label={`Cancelar envio de ${row.name}`} className={actionClass} onClick={() => requests.current.get(row.id)?.abort()}><X size={16} /></button>}
            <button type="button" aria-label={`Remover ${row.name}`} className={`${actionClass} ml-auto hover:text-red-300`} onClick={() => remove(row)}><Trash2 size={16} /></button>
          </div>
        </div>
      </li>)}
    </ol>}
    {rows.some(row => row.status === "error") && <p className="text-xs leading-5 text-amber-200/80">As fotos com falha não serão salvas. Tente novamente ou remova apenas essas fotos. As concluídas estão preservadas. <a href="/admin/login" target="_blank" rel="noopener" className="underline">Entrar em outra aba</a></p>}
    {ready > 0 && <p className="text-xs text-white/50">As fotos pendentes serão enviadas automaticamente ao salvar ou publicar.</p>}
  </section>;
}
