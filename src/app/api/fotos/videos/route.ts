import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { VIDEO_PLAYBACK_BUCKET } from "@/lib/guestPhotos";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const admin = getSupabaseAdmin();
  if (id) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return Response.json({ error: "Solicitud inválida." }, { status: 400 });
    const { data: video, error } = await admin.from("wedding_guest_photos").select("id").eq("id", id).like("content_type", "video/%").not("completed_at", "is", null).maybeSingle();
    if (error || !video) return Response.json({ error: "Video no disponible." }, { status: 404 });
    const playbackPath = `${id}.mp4`;
    const copies = await admin.storage.from(VIDEO_PLAYBACK_BUCKET).list("", { search: playbackPath, limit: 100 });
    if (copies.error) return Response.json({ error: "No pudimos cargar el video. Inténtalo nuevamente." }, { status: 503 });
    if (!copies.data.some(copy => copy.name === playbackPath)) return Response.json({ error: "Este video aún se está preparando para la galería." }, { status: 404 });
    const playback = await admin.storage.from(VIDEO_PLAYBACK_BUCKET).createSignedUrl(playbackPath, 3600);
    if (playback.error || !playback.data) return Response.json({ error: "No pudimos cargar el video. Inténtalo nuevamente." }, { status: 503 });
    return Response.json({ url: playback.data.signedUrl }, { headers: { "Cache-Control": "no-store" } });
  }
  const pageValue = params.get("pagina") ?? "0";
  if (!/^\d{1,4}$/.test(pageValue)) return Response.json({ error: "Página inválida." }, { status: 400 });
  const page = Number(pageValue);
  const { data, error } = await admin.from("wedding_guest_photos").select("id,created_at").like("content_type", "video/%").not("completed_at", "is", null).order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * 24, page * 24 + 24);
  if (error) return Response.json({ error: "No pudimos cargar los videos." }, { status: 503 });
  return Response.json({ videos: (data ?? []).slice(0, 24), hasMore: (data?.length ?? 0) > 24 }, { headers: { "Cache-Control": "no-store" } });
}
