import { hasDashboardAccess } from "@/lib/dashboardAccess";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { isDashboardOrigin } from "../sameOrigin";
import { deleteGuestMedia } from "./deleteGuestMedia";

export async function DELETE(request: Request) {
  if (!(await hasDashboardAccess()))
    return Response.json({ error: "Vuelve a iniciar sesión en el panel." }, { status: 401 });
  if (!isDashboardOrigin(request)) return Response.json({ error: "Origen no permitido." }, { status: 403 });
  const body = await request.json().catch(() => null);
  return deleteGuestMedia(getSupabaseAdmin(), body);
}
