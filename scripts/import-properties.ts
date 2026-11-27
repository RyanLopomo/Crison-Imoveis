import { readFile } from "node:fs/promises";
import { loadEnvConfig } from "@next/env";
import { z } from "zod";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { propertyImages, propertySchema } from "../src/lib/property-validation";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
class ImportError extends Error {}
async function main() {
  const args = process.argv.slice(2); const fileIndex = args.indexOf("--file"); const filename = args[fileIndex + 1];
  if (fileIndex < 0 || !filename || filename.startsWith("--")) throw new ImportError("Informe --file com um JSON de imóveis legítimos e completos. Sem --apply, apenas valida; para gravar, também é necessário --approved.");
  const manifest = z.array(z.object({ id: z.string().regex(/^import-[a-zA-Z0-9_-]{1,50}$/), data: propertySchema }).strict()).min(1).max(1000).parse(JSON.parse(await readFile(filename, "utf8")));
  if (new Set(manifest.map(row => row.id)).size !== manifest.length) throw new ImportError("Há identificadores repetidos no arquivo.");
  const rows = manifest.map(row => {
    const data = propertyImages(row.data);
    if (!data) throw new ImportError("Há imagem inválida no arquivo. Use fotografias próprias no armazenamento configurado.");
    if (data.publicationStatus !== "Rascunho") throw new ImportError("Importações devem entrar como Rascunho; publique explicitamente pelo painel após revisar.");
    return { ...data, id: row.id };
  });
  console.log(`Arquivo validado: ${rows.length} imóveis. IDs estáveis; existentes serão preservados.`);
  if (!args.includes("--apply")) { console.log("Validação concluída sem gravação."); return; }
  if (!args.includes("--approved")) throw new ImportError("Gravação exige autorização do responsável e a opção --approved. Nenhum imóvel foi inserido.");
  if (!process.env.DATABASE_URL) throw new ImportError("DATABASE_URL não está configurada.");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try { const result = await prisma.property.createMany({ data: rows, skipDuplicates: true }); console.log(`Criados ${result.count} rascunhos. Registros já existentes não foram alterados.`); }
  finally { await prisma.$disconnect(); }
}
main().catch(error => { console.error(error instanceof z.ZodError ? "Arquivo inválido: confira os campos obrigatórios, sem inventar informações ausentes." : error instanceof ImportError ? error.message : "Não foi possível ler ou importar o arquivo. Confira o caminho, os dados e a conexão do banco."); process.exitCode = 1; });
