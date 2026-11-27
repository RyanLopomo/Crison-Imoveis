import { AdminProperties } from "@/components/admin/AdminProperties";
import { isAdminAuthenticated } from "@/lib/auth";
import { redirect } from "next/navigation";
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await isAdminAuthenticated())) redirect("/admin/login");
  const { salvo } = await searchParams;
  return <AdminProperties mode="list" savedId={typeof salvo === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(salvo) ? salvo : undefined} />;
}
