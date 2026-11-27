import "server-only";
import { revalidatePath } from "next/cache";
export function revalidatePropertyPages() {
  for (const path of ["/", "/imoveis", "/admin", "/admin/imoveis", "/api/properties"]) revalidatePath(path);
}
