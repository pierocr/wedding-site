import { isDashboardOrigin } from "../sameOrigin";
import { hasDashboardAccess } from "@/lib/dashboardAccess";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { createGuestPhotoPreview } from "@/lib/guestPhotoPreviews";
import { createGuestVideoPreview } from "@/lib/guestVideoPreviews";
import { getMediaInventory } from "../inventory";
import { needsPreview } from "../media";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(request: Request) {
  if (!(await hasDashboardAccess())) return Response.json({ error: "No autorizado." }, { status: 401 });
  if (!isDashboardOrigin(request)) return Response.json({ error: "Solicitud no permitida." }, { status: 403 });
  try {
    const items = (await getMediaInventory()).filter((item) => needsPreview(item) && !item.processing);
    const video = items.find((item) => item.video);
    const batch = video ? [video] : items.slice(0, 5);
    const admin = getSupabaseAdmin();
    let completed = 0;
    for (const item of batch) {
      if (!item.video || !item.playback) {
        // A missing derivative can leave the old status at ready.
        const reset = await admin
          .from("wedding_guest_photos")
          .update({ preview_status: "pending" })
          .eq("id", item.id)
          .eq("preview_status", "ready");
        if (reset.error) throw reset.error;
      }
      if (item.video) {
        if (await createGuestVideoPreview(item.id)) completed++;
      } else {
        const { data } = await admin
          .from("wedding_guest_photos")
          .select("object_path")
          .eq("id", item.id)
          .not("completed_at", "is", null)
          .maybeSingle();
        if (data && (await createGuestPhotoPreview(item.id, data.object_path))) completed++;
      }
    }
    return Response.json({ processed: batch.length, completed });
  } catch {
    return Response.json({ error: "No pudimos preparar las vistas previas." }, { status: 503 });
  }
}
