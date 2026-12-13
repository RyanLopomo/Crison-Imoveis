import { jsonBody, mutationError, publicRateLimit, requireAdminMutation } from "@/lib/security";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PROPERTY_IMAGES_ERROR, propertyImages, propertyInputError, propertySchema } from "@/lib/property-validation";
import { getPublicProperties, paginationHeaders, parseCatalogueQuery } from "@/lib/properties";
import { publicationError } from "@/lib/property-rules";
import { revalidatePropertyPages } from "@/lib/property-revalidation";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    publicRateLimit(request, "properties:list");
    const result = await getPublicProperties(parseCatalogueQuery(new URL(request.url).searchParams));
    return NextResponse.json(result.items, { headers: paginationHeaders(result) });
  } catch (error) {
    return mutationError(error, "properties:list");
  }
}

export async function POST(request: Request) {
  try {
    await requireAdminMutation(request, "properties");
    const input = await jsonBody(request, 65536);
    const parsed = propertySchema.safeParse(input);
    if (!parsed.success) return NextResponse.json({ message: propertyInputError(parsed.error) }, { status: 400 });
    const data = propertyImages(parsed.data);
    if (!data) return NextResponse.json({ message: PROPERTY_IMAGES_ERROR }, { status: 400 });
    const publication = publicationError(data);
    if (publication) return NextResponse.json({ message: publication }, { status: 400 });
    const property = await prisma.property.create({ data });
    revalidatePropertyPages();
    return NextResponse.json(property, { status: 201 });
  } catch (error) {
    return mutationError(error);
  }
}
