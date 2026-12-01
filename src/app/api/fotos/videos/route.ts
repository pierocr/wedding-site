import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { VIDEO_PLAYBACK_BUCKET, VIDEO_POSTER_BUCKET } from "@/lib/guestPhotos";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const admin = getSupabaseAdmin();
  if (id) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return Response.json({ error: "Solicitud inválida." }, { status: 400 });
    const { data: video, error } = await admin.from("wedding_guest_photos").select("id,preview_status").eq("id", id).like("content_type", "video/%").not("completed_at", "is", null).maybeSingle();
    if (error || !video) return Response.json({ error: "Video no disponible." }, { status: 404 });
    const playbackPath = `${id}.mp4`;
    const copies = await admin.storage.from(VIDEO_PLAYBACK_BUCKET).list("", { search: playbackPath, limit: 100 });
    if (copies.error) return Response.json({ error: "No pudimos cargar el video. Inténtalo nuevamente." }, { status: 503 });
    if (!copies.data.some(copy => copy.name === playbackPath)) return Response.json({ error: "Video no disponible.", code: video.preview_status === "failed" ? "failed" : "processing" }, { status: 404 });
    const playback = await admin.storage.from(VIDEO_PLAYBACK_BUCKET).createSignedUrl(playbackPath, 3600);
    if (playback.error || !playback.data) return Response.json({ error: "No pudimos cargar el video. Inténtalo nuevamente." }, { status: 503 });
    return Response.json({ url: playback.data.signedUrl }, { headers: { "Cache-Control": "no-store" } });
  }
  const pageValue = params.get("pagina") ?? "0";
  if (!/^\d{1,4}$/.test(pageValue)) return Response.json({ error: "Página inválida." }, { status: 400 });
  const page = Number(pageValue);
  const { data, error } = await admin.from("wedding_guest_photos").select("id,created_at").like("content_type", "video/%").not("completed_at", "is", null).order("created_at", { ascending: false }).order("id", { ascending: false }).range(page * 24, page * 24 + 24);
  if (error) return Response.json({ error: "No pudimos cargar los videos." }, { status: 503 });
  const videos = (data ?? []).slice(0, 24);
  // Posters are optional: a Storage outage must not hide playable videos.
  const posters = new Map<string, { name: string; seconds: number | null }>();
  try {
    const store = admin.storage.from(VIDEO_POSTER_BUCKET);
    let offset = 0;
    while (true) {
      const result = await store.list("", { limit: 1000, offset });
      if (result.error) throw result.error;
      for (const file of result.data) {
        const match = /^([0-9a-f-]{36})(?:-(\d+))?\.jpg$/i.exec(file.name);
        if (match && (!posters.has(match[1]!) || (match[2] && posters.get(match[1]!)?.seconds == null))) posters.set(match[1]!, { name: file.name, seconds: match[2] ? Number(match[2]) : null });
      }
      if (result.data.length < 1000) break;
      offset += result.data.length;
    }
    const files = videos.flatMap(video => { const poster = posters.get(video.id); return poster ? [poster.name] : []; });
    const signed = files.length ? await store.createSignedUrls(files, 3600) : null;
    const urls = new Map(files.map((name, index) => [name, signed?.data?.[index]?.signedUrl]));
    return Response.json({ videos: videos.map(video => { const poster = posters.get(video.id); return { ...video, posterUrl: poster ? urls.get(poster.name) || null : null, durationSeconds: poster?.seconds ?? null }; }), hasMore: (data?.length ?? 0) > 24 }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ videos, hasMore: (data?.length ?? 0) > 24 }, { headers: { "Cache-Control": "no-store" } });
  }
}
