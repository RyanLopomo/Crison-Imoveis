import { isAdminAuthenticated } from "@/lib/auth";
import { NextResponse } from "next/server";
import { getAdminProperties, paginationHeaders, parseAdminQuery } from "@/lib/properties";
import { mutationError } from "@/lib/security";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!(await isAdminAuthenticated())) return NextResponse.json({ message: "Acesso negado." }, { status: 401 });
  try {
    const result = await getAdminProperties(parseAdminQuery(new URL(request.url).searchParams));
    return NextResponse.json(result.items, { headers: paginationHeaders(result) });
  } catch (error) { return mutationError(error); }
}
