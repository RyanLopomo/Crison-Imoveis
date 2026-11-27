export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_PROPERTY_IMAGES = 20;
export const IMAGE_ACCEPT = ".jpg,.jpeg,.png,.webp,.avif,image/jpeg,image/png,image/webp,image/avif";
export const LOCAL_IMAGE_PATH = /^\/api\/media\/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.webp$/;

export function imageFileError(file: Pick<File, "name" | "size" | "type">): string | null {
  if (!file.size) return "O arquivo está vazio. Selecione uma imagem válida.";
  if (file.size > MAX_IMAGE_BYTES) return "A imagem ultrapassa o limite de 4 MB.";
  if (/\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type)) return "HEIC/HEIF não é suportado neste servidor. Exporte a foto como JPG, PNG ou WebP no celular.";
  if (/\.bmp$/i.test(file.name) || /image\/(?:x-)?bmp/i.test(file.type)) return "BMP não é suportado. Exporte a imagem como JPG, PNG ou WebP.";
  if (!/\.(jpe?g|png|webp|avif)$/i.test(file.name)) return "Formato não suportado. Use JPG, JPEG, PNG, WebP ou AVIF.";
  if (file.type && !["image/jpeg", "image/png", "image/webp", "image/avif", "application/octet-stream"].includes(file.type)) return "O tipo do arquivo não corresponde a uma imagem suportada.";
  return null;
}
