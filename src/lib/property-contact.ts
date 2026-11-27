import { createWhatsappLink } from "@/data/site";
export function propertyContactLink(property: { id: string; title: string }) {
  return createWhatsappLink(`Olá, tenho interesse no imóvel: ${property.title}. Referência: ${property.id}.`);
}
