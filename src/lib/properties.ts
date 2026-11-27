import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { ADMIN_PROPERTY_FILTERS, isPublicProperty, PROPERTY_ORDER, PROPERTY_TYPES, PUBLIC_VISIBILITY } from "./property-rules";
import { PublicError } from "./security";

export const propertyEditSelect = {
  title: true, description: true, price: true, type: true, category: true, city: true, neighborhood: true,
  address: true, bedrooms: true, bathrooms: true, parkingSpots: true, area: true,
  imageUrl: true, imageUrls: true, status: true, publicationStatus: true, featured: true,
} as const;
export const publicPropertySelect = { ...propertyEditSelect, id: true, createdAt: true, updatedAt: true } as const;
export type PublicProperty = Prisma.PropertyGetPayload<{ select: typeof publicPropertySelect }>;
const pageNumber = z.coerce.number().int().min(1).max(100000).default(1);
const publicQuerySchema = z.object({
  page: pageNumber, pageSize: z.coerce.number().int().min(1).max(100).default(12),
  type: z.enum(PROPERTY_TYPES).optional(),
  city: z.string().trim().max(100).optional(), category: z.string().trim().max(100).optional(),
  maxPrice: z.coerce.number().int().min(1).max(2_000_000_000).optional(),
  destaque: z.enum(["1", "0"]).optional(),
});
export type CatalogueQuery = z.infer<typeof publicQuerySchema>;
type QueryInput = URLSearchParams | Record<string, string | string[] | undefined>;
function queryValues(input: QueryInput) {
  const values = input instanceof URLSearchParams ? Object.fromEntries(input) : input;
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));
}
export function parseCatalogueQuery(input: QueryInput) {
  const result = publicQuerySchema.safeParse(queryValues(input));
  if (!result.success) throw new PublicError("Filtros inválidos. Confira os filtros e o número da página.");
  return result.data;
}
export function parseAdminQuery(input: QueryInput) {
  const result = z.object({ page: pageNumber, pageSize: z.coerce.number().int().min(1).max(100).default(20), filtro: z.enum(ADMIN_PROPERTY_FILTERS).default("Todos") }).safeParse(queryValues(input));
  if (!result.success) throw new PublicError("Filtro administrativo inválido.");
  return result.data;
}
function publicWhere(query?: Partial<CatalogueQuery>): Prisma.PropertyWhereInput {
  return { ...PUBLIC_VISIBILITY,
    ...(query?.type ? { type: query.type } : {}), ...(query?.city ? { city: { equals: query.city, mode: "insensitive" } } : {}),
    ...(query?.category ? { category: query.category } : {}), ...(query?.maxPrice ? { price: { lte: query.maxPrice } } : {}),
    ...(query?.destaque === "1" ? { featured: true } : {}),
  };
}
async function pageOfProperties(where: Prisma.PropertyWhereInput, requested: number, pageSize: number) {
  return prisma.$transaction(async tx => {
    const total = await tx.property.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / pageSize)); const page = Math.min(requested, totalPages);
    const items = await tx.property.findMany({ where, select: publicPropertySelect, orderBy: [...PROPERTY_ORDER], skip: (page - 1) * pageSize, take: pageSize });
    return { items, total, page, pageSize, totalPages };
  }, { isolationLevel: "RepeatableRead" });
}
export function getPublicProperties(query: CatalogueQuery = parseCatalogueQuery({})) { return pageOfProperties(publicWhere(query), query.page, query.pageSize); }
export function getPublicProperty(id: string) { return prisma.property.findFirst({ where: { ...publicWhere(), id }, select: publicPropertySelect }); }
export function getFeaturedProperties() { return prisma.property.findMany({ where: { ...publicWhere(), featured: true }, select: publicPropertySelect, orderBy: [...PROPERTY_ORDER], take: 3 }); }
export async function getPublicFacets() {
  const [types, cities, categories] = await Promise.all([
    prisma.property.findMany({ where: publicWhere(), distinct: ["type"], select: { type: true }, orderBy: { type: "asc" } }),
    prisma.property.findMany({ where: publicWhere(), distinct: ["city"], select: { city: true }, orderBy: { city: "asc" } }),
    prisma.property.findMany({ where: publicWhere(), distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } }),
  ]);
  return { types: types.map(row => row.type), cities: cities.map(row => row.city), categories: categories.map(row => row.category) };
}
export function getAdminProperties(query = parseAdminQuery({})) {
  const filters: Record<typeof ADMIN_PROPERTY_FILTERS[number], Prisma.PropertyWhereInput> = {
    Todos: {}, Publicados: { publicationStatus: "Publicado" }, Rascunhos: { publicationStatus: "Rascunho" },
    Reservados: { status: "Reservado" }, Vendidos: { status: "Vendido" }, Despublicados: { publicationStatus: "Despublicado" }, Alugados: { status: "Alugado" },
  };
  return pageOfProperties(filters[query.filtro], query.page, query.pageSize);
}
export async function getPropertyCounts() {
  const groups = await prisma.property.groupBy({ by: ["status", "publicationStatus"], _count: { _all: true } });
  const counts = { total: 0, visible: 0, published: 0, drafts: 0, reserved: 0, sold: 0, unpublished: 0, rented: 0 };
  for (const row of groups) {
    const n = row._count._all; counts.total += n;
    if (isPublicProperty(row)) counts.visible += n;
    if (row.publicationStatus === "Publicado") counts.published += n;
    if (row.publicationStatus === "Rascunho") counts.drafts += n;
    if (row.publicationStatus === "Despublicado") counts.unpublished += n;
    if (row.status === "Reservado") counts.reserved += n;
    if (row.status === "Vendido") counts.sold += n;
    if (row.status === "Alugado") counts.rented += n;
  }
  return counts;
}
export function paginationHeaders(result: { total: number; page: number; pageSize: number; totalPages: number }) {
  return { "Cache-Control": "private, no-store", "X-Total-Count": String(result.total), "X-Page": String(result.page), "X-Page-Size": String(result.pageSize), "X-Total-Pages": String(result.totalPages) };
}
