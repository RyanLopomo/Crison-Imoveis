import { Header } from "@/components/header";
import { PropertyCard } from "@/components/PropertyCard";
import { Filters } from "@/components/Filters";
import { getPublicFacets, getPublicProperties, parseCatalogueQuery } from "@/lib/properties";
import type { CatalogueQuery } from "@/lib/properties";
import { PublicError } from "@/lib/security";

export const dynamic = "force-dynamic";
export default async function ImoveisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  let query: CatalogueQuery;
  try { query = parseCatalogueQuery(raw); }
  catch (error) { if (!(error instanceof PublicError)) throw error; return <main className="min-h-screen bg-[#080808] px-6 pb-20 pt-32 text-white"><Header /><h1 className="font-serif text-4xl">Imóveis disponíveis</h1><p role="alert" className="mt-8 text-amber-200">{error.message}</p><a href="/imoveis" className="mt-4 inline-block text-[#D6A84F] underline">Limpar filtros</a></main>; }
  const [result, options] = await Promise.all([getPublicProperties(query), getPublicFacets()]);
  function pageLink(page: number) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (key !== "page" && value !== undefined) params.set(key, String(value));
    params.set("page", String(page)); return `/imoveis?${params}`;
  }
  return <main className="min-h-screen bg-[#080808] text-white"><Header />
    <section className="mx-auto max-w-7xl px-6 pb-20 pt-32">
      <h1 className="mb-10 font-serif text-4xl md:text-6xl">Imóveis disponíveis</h1>
      <Filters values={query} options={options} />
      <p role="status" className="mb-6 text-sm text-white/60">{result.total} {result.total === 1 ? "imóvel encontrado" : "imóveis encontrados"}</p>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">{result.items.map(property => <PropertyCard key={property.id} property={property} />)}</div>
      {result.total === 0 && <p className="rounded-2xl border border-white/10 p-8 text-white/60">Nenhum imóvel disponível para os filtros selecionados. <a href="/imoveis" className="text-[#D6A84F] underline">Ver todo o catálogo</a></p>}
      {result.totalPages > 1 && <nav aria-label="Páginas do catálogo" className="mt-10 flex flex-wrap items-center justify-center gap-4 text-sm">
        {result.page > 1 && <a href={pageLink(result.page - 1)} className="rounded-full border border-white/20 px-5 py-3">Página anterior</a>}
        <span>Página {result.page} de {result.totalPages}</span>
        {result.page < result.totalPages && <a href={pageLink(result.page + 1)} className="rounded-full border border-white/20 px-5 py-3">Próxima página</a>}
      </nav>}
    </section>
  </main>;
}
