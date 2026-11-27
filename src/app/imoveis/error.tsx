"use client";
export default function CatalogueError({ reset }: { reset: () => void }) {
  return <main className="mx-auto min-h-screen max-w-5xl px-6 py-32 text-white"><h1 className="font-serif text-4xl">Não foi possível carregar os imóveis.</h1><p role="alert" className="mt-4 text-white/60">O catálogo está temporariamente indisponível. Seus filtros foram preservados na URL.</p><button type="button" onClick={reset} className="mt-6 rounded-full bg-[#D6A84F] px-6 py-3 font-semibold text-black">Tentar novamente</button></main>;
}
