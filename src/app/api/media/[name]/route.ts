import { NextResponse } from "next/server";
import { LOCAL_IMAGE_PATH } from "@/lib/image-policy";
import { readLocalImage } from "@/lib/image-storage";
export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!LOCAL_IMAGE_PATH.test(`/api/media/${name}`)) return new NextResponse(null, { status: 404 });
  const image = await readLocalImage(name);
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(new Uint8Array(image), { headers: { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=31536000, immutable", "Content-Disposition": "inline" } });
}
