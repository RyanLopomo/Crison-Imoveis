import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { BlobAccessError, BlobStoreNotFoundError, put } from "@vercel/blob";
import { logServerError, PublicError } from "./security";

function driver() {
  const value = process.env.IMAGE_STORAGE_DRIVER || "vercel";
  if (!["vercel", "local"].includes(value)) throw new PublicError("O armazenamento de imagens está configurado incorretamente.", 503);
  if (value === "local" && process.env.VERCEL) throw new PublicError("Use Vercel Blob neste ambiente. O disco local da hospedagem não é persistente.", 503);
  return value;
}
// Runtime media lives on a persistent volume; never bundle its files into a deployment.
const directory = () => path.resolve(/* turbopackIgnore: true */ process.env.LOCAL_IMAGE_DIR || path.join(process.cwd(), ".local", "uploads"));

export async function saveImage(bytes: Buffer, signal: AbortSignal) {
  const name = `${randomUUID()}.webp`;
  if (driver() === "local") {
    signal.throwIfAborted();
    try {
      await mkdir(directory(), { recursive: true });
      await writeFile(path.join(directory(), name), bytes, { flag: "wx", signal });
    } catch (error) {
      if (signal.aborted) throw new PublicError("O envio foi cancelado ou excedeu o tempo limite. Tente novamente.", 504);
      logServerError("upload:local", error);
      if (error instanceof Error && "code" in error && ["EACCES", "EPERM", "EROFS", "ENOSPC"].includes(String(error.code))) throw new PublicError("O servidor não conseguiu gravar a imagem. Verifique espaço e permissão do armazenamento.", 503);
      throw new PublicError("Não foi possível armazenar esta imagem. Tente novamente.", 503);
    }
    return `/api/media/${name}`;
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new PublicError("Armazenamento não configurado. Configure BLOB_READ_WRITE_TOKEN de um Vercel Blob público no servidor.", 503);
  try {
    const blob = await put(`properties/${name}`, bytes, { access: "public", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: false, abortSignal: signal });
    return blob.url;
  } catch (error) {
    if (signal.aborted) throw new PublicError("O armazenamento demorou para responder. Tente novamente.", 504);
    logServerError("upload:blob", error);
    if (error instanceof BlobAccessError || error instanceof BlobStoreNotFoundError) throw new PublicError("Não foi possível acessar o armazenamento. Verifique a chave e se o Blob é público.", 503);
    throw new PublicError("O serviço de armazenamento está indisponível. Tente novamente.", 503);
  }
}

export async function readLocalImage(name: string) {
  if (driver() !== "local") return null;
  try { return await readFile(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ directory(), name)); } catch { return null; }
}
