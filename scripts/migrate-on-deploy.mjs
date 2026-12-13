// Applies pending Prisma migrations during Vercel production builds only.
// Preview deployments and local builds never touch a database here.
// Migrations run before the new code goes live, so keep them additive.
import { spawnSync } from "node:child_process";

if (process.env.VERCEL_ENV !== "production") {
  console.log("[migrate-on-deploy] Não é deploy de produção na Vercel; migrations ignoradas.");
  process.exit(0);
}

console.log("[migrate-on-deploy] Aplicando migrations pendentes (prisma migrate deploy)...");
const result = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", shell: process.platform === "win32" });
process.exit(result.status ?? 1);
