import { z } from "zod";
import { LOCAL_IMAGE_PATH, MAX_PROPERTY_IMAGES } from "./image-policy";
import { PROPERTY_STATUSES, PROPERTY_TYPES, PUBLICATION_STATES } from "./property-rules";

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalNumber = z.union([z.number().int().min(0).max(10000), z.null()]).optional();

const propertyInputSchema = z.object({
  title: text(120),
  description: text(3000),
  price: z.preprocess((value) => typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value, z.number().int().min(1).max(2_000_000_000)),
  type: z.enum(PROPERTY_TYPES),
  category: z.enum(["Minha Casa Minha Vida", "Médio Padrão", "Alto Padrão", "Terreno", "Fazenda"]),
  city: text(100),
  neighborhood: text(100),
  address: z.union([z.string().trim().max(200), z.null()]).optional(),
  bedrooms: optionalNumber,
  bathrooms: optionalNumber,
  parkingSpots: optionalNumber,
  area: optionalNumber,
  imageUrl: z.string().min(1).max(2048),
  imageUrls: z.array(z.string().min(1).max(2048)).min(1).max(MAX_PROPERTY_IMAGES).optional(),
  status: z.enum(PROPERTY_STATUSES),
  publicationStatus: z.enum(PUBLICATION_STATES),
  featured: z.boolean(),
}).strict();
export const propertySchema = propertyInputSchema.extend({ status: z.enum(PROPERTY_STATUSES).default("Disponível"), publicationStatus: z.enum(PUBLICATION_STATES).default("Rascunho"), featured: z.boolean().default(false) });
export const propertyUpdateSchema = propertyInputSchema.partial().refine(value => Object.keys(value).length > 0, "Informe os dados que deseja atualizar.");

export function propertyImages(data: z.infer<typeof propertySchema>, existingImages: string[] = []) {
  const images = data.imageUrls ?? [data.imageUrl];
  if (new Set(images).size !== images.length || !images.every(image => isAllowedImageUrl(image) || existingImages.includes(image)) || data.imageUrl !== images[0]) return null;
  return { ...data, imageUrl: images[0], imageUrls: images };
}

export function isAllowedImageUrl(value: string) {
  try {
    if (process.env.IMAGE_STORAGE_DRIVER === "local" && !process.env.VERCEL && LOCAL_IMAGE_PATH.test(value)) return true;
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && /^[a-z0-9-]+(?:\.public)?\.blob\.vercel-storage\.com$/.test(url.hostname);
  } catch {
    return false;
  }
}
