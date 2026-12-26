import { createGuestVideoPreview } from "@/lib/guestVideoPreviews";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { VIDEO_PLAYBACK_BUCKET, VIDEO_POSTER_BUCKET } from "@/lib/guestPhotos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Daily recovery for interrupted conversions; normal uploads start processing immediately.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "No autorizado." }, { status: 401 });
  try {
    const admin = getSupabaseAdmin();
    const existing = new Set<string>();
    for (let offset = 0;; offset += 1000) {
      const page = await admin.storage.from(VIDEO_PLAYBACK_BUCKET).list("", { limit: 1000, offset });
      if (page.error) throw page.error;
      for (const file of page.data) existing.add(file.name);
      if (page.data.length < 1000) break;
    }
    const posterIds = new Set<string>();
    for (let offset = 0;; offset += 1000) {
      const page = await admin.storage.from(VIDEO_POSTER_BUCKET).list("", { limit: 1000, offset });
      if (page.error) throw page.error;
      for (const file of page.data) { const match = /^([0-9a-f-]{36})(?:-\d+)?\.jpg$/i.exec(file.name); if (match) posterIds.add(match[1]!); }
      if (page.data.length < 1000) break;
    }
    const stale = new Date(Date.now() - 10 * 60_000).toISOString();
    for (let offset = 0;; offset += 100) {
      // One job per run: rotate retries so a broken upload cannot block newer videos.
      const page = await admin.from("wedding_guest_photos").select("id,preview_status,preview_attempted_at").like("content_type", "video/%").not("completed_at", "is", null)
        .order("preview_attempted_at", { ascending: true, nullsFirst: true })
        .order("created_at", { ascending: true }).order("id", { ascending: true }).range(offset, offset + 99);
      if (page.error) throw page.error;
      const pending = page.data.find(video => {
        if (existing.has(`${video.id}.mp4`)) return !posterIds.has(video.id);
        return video.preview_status === "pending" || ((video.preview_status === "failed" || video.preview_status === "processing") && (!video.preview_attempted_at || video.preview_attempted_at < stale));
      });
      if (pending) return Response.json({ processed: 1, ready: await createGuestVideoPreview(pending.id) });
      if (page.data.length < 100) break;
    }
    return Response.json({ processed: 0 });
  } catch {
    console.error("Video recovery failed");
    return Response.json({ error: "No pudimos recuperar el procesamiento." }, { status: 503 });
  }
}
