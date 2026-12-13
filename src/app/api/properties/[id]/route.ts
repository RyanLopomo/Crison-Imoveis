import { jsonBody, mutationError, publicRateLimit, requireAdminMutation } from "@/lib/security";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PROPERTY_IMAGES_ERROR, propertyImages, propertyInputError, propertySchema, propertyUpdateSchema } from "@/lib/property-validation";
import { getPublicProperty, propertyEditSelect } from "@/lib/properties";
import { publicationError } from "@/lib/property-rules";
import { revalidatePropertyPages } from "@/lib/property-revalidation";

type Params = { params: Promise<{ id: string }> };
const idSchema = /^[a-zA-Z0-9_-]{1,64}$/;

export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  if (!idSchema.test(id)) return NextResponse.json({ message: "Imóvel não encontrado." }, { status: 404 });
  try {
    publicRateLimit(request, "properties:get");
    const property = await getPublicProperty(id);
    if (!property) return NextResponse.json({ message: "Imóvel não encontrado." }, { status: 404 });
    return NextResponse.json(property, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return mutationError(error, "properties:get");
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  if (!idSchema.test(id)) return NextResponse.json({ message: "Imóvel não encontrado." }, { status: 404 });
  try {
    await requireAdminMutation(request, "properties");
    const input = propertyUpdateSchema.safeParse(await jsonBody(request, 65536));
    if (!input.success) return NextResponse.json({ message: propertyInputError(input.error) }, { status: 400 });
    const existing = await prisma.property.findUnique({ where: { id }, select: propertyEditSelect });
    if (!existing) return NextResponse.json({ message: "Imóvel não encontrado." }, { status: 404 });
    const images = input.data.imageUrls ?? (input.data.imageUrl ? [input.data.imageUrl, ...existing.imageUrls.filter(url => url !== input.data.imageUrl)] : existing.imageUrls.length ? existing.imageUrls : [existing.imageUrl]);
    const parsed = propertySchema.safeParse({ ...existing, ...input.data, imageUrls: images, imageUrl: input.data.imageUrl ?? images[0] });
    if (!parsed.success) return NextResponse.json({ message: propertyInputError(parsed.error) }, { status: 400 });
    const data = propertyImages(parsed.data, [existing.imageUrl, ...existing.imageUrls]);
    if (!data) return NextResponse.json({ message: PROPERTY_IMAGES_ERROR }, { status: 400 });
    const publication = publicationError(data, existing);
    if (publication) return NextResponse.json({ message: publication }, { status: 400 });
    const changes = { ...input.data, ...(input.data.imageUrl !== undefined || input.data.imageUrls !== undefined ? { imageUrl: data.imageUrl, imageUrls: data.imageUrls } : {}) };
    const result = await prisma.property.updateMany({ where: { id }, data: changes });
    if (result.count === 0) return NextResponse.json({ message: "Imóvel não encontrado." }, { status: 404 });
    const property = await prisma.property.findUnique({ where: { id } });
    revalidatePropertyPages();
    return NextResponse.json(property);
  } catch (error) {
    return mutationError(error);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const { id } = await params;
  if (!idSchema.test(id)) return NextResponse.json({ message: "Imóvel não encontrado." }, { status: 404 });
  try {
    await requireAdminMutation(request, "properties");
    const result = await prisma.property.deleteMany({ where: { id } });
    if (result.count === 0) return NextResponse.json({ message: "Imóvel não encontrado." }, { status: 404 });
    revalidatePropertyPages();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return mutationError(error);
  }
}
