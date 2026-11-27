import type { CatalogueQuery } from "@/lib/properties";
type Props = { values: CatalogueQuery; options: { types: string[]; cities: string[]; categories: string[] } };
export function Filters({ values, options }: Props) {
  return <form action="/imoveis" method="get" aria-label="Filtrar imóveis" className="mb-8 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="space-y-2 text-sm text-white/70"><span>Tipo</span><select name="type" aria-label="Tipo de imóvel" defaultValue={values.type || ""} className="admin-input"><option value="">Todos os tipos</option>{options.types.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="space-y-2 text-sm text-white/70"><span>Cidade</span><select name="city" aria-label="Cidade" defaultValue={values.city || ""} className="admin-input"><option value="">Todas as cidades</option>{options.cities.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="space-y-2 text-sm text-white/70"><span>Categoria</span><select name="category" aria-label="Categoria" defaultValue={values.category || ""} className="admin-input"><option value="">Todas as categorias</option>{options.categories.map(value => <option key={value}>{value}</option>)}</select></label>
      <label className="space-y-2 text-sm text-white/70"><span>Preço máximo</span><input type="number" name="maxPrice" aria-label="Preço máximo" min={1} max={2000000000} defaultValue={values.maxPrice} placeholder="Sem limite" className="admin-input" /></label>
    </div>
    <div className="flex flex-wrap items-center gap-4">
      <label className="mr-auto flex min-h-11 items-center gap-2 text-sm text-white/70"><input type="checkbox" name="destaque" value="1" defaultChecked={values.destaque === "1"} className="h-4 w-4 accent-[#D6A84F]" />Somente destaques</label>
      <a href="/imoveis" className="rounded-full border border-white/20 px-5 py-3 text-sm text-white/70">Limpar filtros</a>
      <button type="submit" className="rounded-full bg-[#D6A84F] px-6 py-3 text-sm font-bold text-black hover:bg-white">Filtrar</button>
    </div>
  </form>;
}
