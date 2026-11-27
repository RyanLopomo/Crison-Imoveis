import { NextResponse } from "next/server";
import sharp from "sharp";
import { boundedBody, mutationError, PublicError, requireAdminMutation } from "@/lib/security";
import { imageFileError, MAX_IMAGE_BYTES } from "@/lib/image-policy";
import { saveImage } from "@/lib/image-storage";

export const runtime = "nodejs";
export const maxDuration = 45;

export async function POST(request: Request) {
  try {
    await requireAdminMutation(request, "upload", 120);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) throw new PublicError("Envie uma imagem usando o seletor de arquivos.");
    const body = await boundedBody(request, MAX_IMAGE_BYTES + 65536);
    let form: FormData;
    try { form = await new Response(new Uint8Array(body), { headers: { "Content-Type": request.headers.get("content-type")! } }).formData(); }
    catch { throw new PublicError("O envio da imagem está incompleto. Tente novamente."); }
    const file = form.get("file");
    if (!(file instanceof File)) throw new PublicError("Selecione uma imagem para enviar.");
    const validation = imageFileError(file);
    if (validation) throw new PublicError(validation, file.size > MAX_IMAGE_BYTES ? 413 : 400);
    // Never use the supplied name as a destination. Permit normal punctuation, reject unsafe paths.
    if (file.name.length > 240 || /[\\/\x00-\x1f]/.test(file.name) || /\.(?:php\d*|html?|svg|js|exe|sh|bat)(?:\.|$)/i.test(file.name)) throw new PublicError("Nome de arquivo inválido. Renomeie a imagem e tente novamente.");
    const source = Buffer.from(await file.arrayBuffer());
    const detected = source.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? "png"
      : source[0] === 255 && source[1] === 216 && source[2] === 255 ? "jpeg"
      : source.toString("ascii", 0, 4) === "RIFF" && source.toString("ascii", 8, 12) === "WEBP" ? "webp"
      : source.toString("ascii", 4, 8) === "ftyp" && /avif|avis/.test(source.toString("ascii", 8, 40)) ? "avif" : null;
    if (!detected) throw new PublicError("A imagem está corrompida ou inválida.");
    const extension = file.name.split(".").pop()!.toLowerCase().replace("jpg", "jpeg");
    if (extension !== detected || file.type && file.type !== "application/octet-stream" && file.type !== `image/${detected}`) throw new PublicError("O formato real da imagem não corresponde ao arquivo.");
    let normalized: Buffer;
    let width: number;
    let height: number;
    try {
      const image = sharp(source, { limitInputPixels: 40_000_000, failOn: "warning", animated: false });
      const meta = await image.metadata();
      if (!meta.width || !meta.height || meta.width > 12000 || meta.height > 12000 || meta.width * meta.height > 40_000_000) throw new PublicError("A imagem excede 40 megapixels ou 12.000 pixels por lado. Reduza a resolução.");
      if ((meta.pages ?? 1) > 1) throw new PublicError("Imagens animadas ou com várias páginas não são suportadas.");
      if (meta.format !== (detected === "avif" ? "heif" : detected)) throw new PublicError("A imagem está corrompida ou inválida.");
      // Rotate by EXIF, preserve ratio, strip metadata (including GPS), encode actual WebP.
      const result = await image.rotate().resize({ width: 2560, height: 2560, fit: "inside", withoutEnlargement: true }).webp({ quality: 88, effort: 4 }).timeout({ seconds: 15 }).toBuffer({ resolveWithObject: true });
      normalized = result.data; width = result.info.width; height = result.info.height;
    } catch (error) {
      if (error instanceof PublicError) throw error;
      if (error instanceof Error && /pixel limit/i.test(error.message)) throw new PublicError("A imagem excede o limite de 40 megapixels. Reduza a resolução.");
      throw new PublicError("A imagem está corrompida ou inválida. Exporte uma nova cópia.");
    }
    if (normalized.byteLength > MAX_IMAGE_BYTES) throw new PublicError("A imagem otimizada ultrapassa 4 MB. Reduza a resolução.", 413);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30000)]);
    const url = await saveImage(normalized, signal);
    return NextResponse.json({ url, width, height, size: normalized.byteLength, contentType: "image/webp" }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return mutationError(error); }
}
