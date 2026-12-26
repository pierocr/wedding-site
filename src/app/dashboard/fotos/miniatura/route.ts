import { hasDashboardAccess } from "@/lib/dashboardAccess";
import { renderPreview } from "@/lib/guestPhotoPreviews";
import {
  PHOTO_BUCKET,
  PHOTO_MAX_BYTES,
  PHOTO_PREVIEW_BUCKET,
  VIDEO_PLAYBACK_BUCKET,
  VIDEO_POSTER_BUCKET,
} from "@/lib/guestPhotos";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { z } from "zod";

export async function GET(request: Request) {
  if (!(await hasDashboardAccess())) return new Response("No autorizado", { status: 401 });
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const type = params.get("tipo") ?? "foto";
  const seconds = params.get("duracion");
  if (
    !id ||
    !z.uuid().safeParse(id).success ||
    !["foto", "video", "portada", "privada"].includes(type) ||
    (seconds !== null && !/^\d{1,10}$/.test(seconds))
  ) {
    return new Response("Solicitud inválida", { status: 400 });
  }
  const admin = getSupabaseAdmin();
  const headers = { "Cache-Control": "private, no-store" };
  const unavailable = () => new Response("Vista previa no disponible", { status: 404, headers });
  if (type === "privada") {
    // Never write unconfirmed uploads into the public gallery's preview bucket.
    const { data: row } = await admin
      .from("wedding_guest_photos")
      .select("object_path")
      .eq("id", id)
      .like("content_type", "image/%")
      .is("completed_at", null)
      .maybeSingle();
    if (!row) return unavailable();
    const { data } = await admin.storage.from(PHOTO_BUCKET).download(row.object_path);
    if (!data?.size || data.size > PHOTO_MAX_BYTES) return unavailable();
    try {
      const preview = await renderPreview(Buffer.from(await data.arrayBuffer()), row.object_path);
      return new Response(new Uint8Array(preview), { headers: { ...headers, "Content-Type": "image/webp" } });
    } catch {
      return unavailable();
    }
  }
  const [bucket, path] =
    type === "video"
      ? [VIDEO_PLAYBACK_BUCKET, id + ".mp4"]
      : type === "portada"
        ? [VIDEO_POSTER_BUCKET, id + (seconds ? "-" + seconds : "") + ".jpg"]
        : [PHOTO_PREVIEW_BUCKET, id + ".webp"];
  const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, type === "video" ? 3600 : 300);
  if (error || !data) return unavailable();
  return new Response(null, { status: 303, headers: { ...headers, Location: data.signedUrl } });
}
