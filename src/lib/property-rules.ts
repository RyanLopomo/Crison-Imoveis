export const PROPERTY_STATUSES = ["Disponível", "Reservado", "Vendido", "Alugado"] as const;
export const PROPERTY_TYPES = ["Casa", "Apartamento", "Terreno", "Fazenda"] as const;
export const PUBLICATION_STATES = ["Rascunho", "Publicado", "Despublicado"] as const;
export const ADMIN_PROPERTY_FILTERS = ["Todos", "Publicados", "Rascunhos", "Reservados", "Vendidos", "Despublicados", "Alugados"] as const;
export type AdminPropertyFilter = typeof ADMIN_PROPERTY_FILTERS[number];
export const PUBLIC_VISIBILITY = { publicationStatus: "Publicado", status: "Disponível" } as const;
export const PROPERTY_ORDER = [{ updatedAt: "desc" }, { id: "asc" }] as const;
export const FEATURED_ORDER_DESCRIPTION = "A home exibe até três destaques publicados e disponíveis, pela atualização mais recente. Em empate, vale a ordem do identificador. Os demais aparecem no catálogo.";
export function isPublicProperty(property: { status: string; publicationStatus: string }) {
  return property.status === PUBLIC_VISIBILITY.status && property.publicationStatus === PUBLIC_VISIBILITY.publicationStatus;
}
export function publicationError(next: { status: string; publicationStatus: string }, previous?: { publicationStatus: string }) {
  return next.publicationStatus === "Publicado" && previous?.publicationStatus !== "Publicado" && next.status !== "Disponível"
    ? "Para publicar, defina a disponibilidade como Disponível. Reservados, vendidos e alugados ficam fora do site." : null;
}
