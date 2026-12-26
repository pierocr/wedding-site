import "server-only";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { PHOTO_BUCKET, PHOTO_PREVIEW_BUCKET, VIDEO_PLAYBACK_BUCKET, VIDEO_POSTER_BUCKET } from "@/lib/guestPhotos";
import type { MediaItem } from "./media";

export async function getMediaInventory(): Promise<MediaItem[]> {
  const admin = getSupabaseAdmin();
  async function files(bucket: string) {
    const names = new Set<string>();
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage
        .from(bucket)
        .list("", { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw error;
      for (const file of data) if (file.id) names.add(file.name);
      if (data.length < 1000) return names;
    }
  }
  async function uploads() {
    const rows = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await admin
        .from("wedding_guest_photos")
        .select(
          "id,object_path,original_name,guest_name,file_size,created_at,completed_at,preview_status,preview_attempted_at,content_type",
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(start, start + 499);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 500) return rows;
    }
  }
  const [rows, originals, photos, copies, posters] = await Promise.all([
    uploads(),
    files(PHOTO_BUCKET),
    files(PHOTO_PREVIEW_BUCKET),
    files(VIDEO_PLAYBACK_BUCKET),
    files(VIDEO_POSTER_BUCKET),
  ]);
  // Older imports can have a complete MP4 and JPEG even when the row still says pending.
  const durations = new Map<string, number | null>();
  for (const name of posters) {
    const match = /^([a-f0-9-]{36})(?:-(\d+))?\.jpg$/i.exec(name);
    if (match && (match[2] || !durations.has(match[1]!)))
      durations.set(match[1]!, match[2] ? Number(match[2]) : null);
  }
  return rows.map((row) => {
    const id = row.id;
    const video = row.content_type.startsWith("video/");
    const hasOriginal = originals.has(row.object_path);
    const seconds = durations.get(id) ?? null;
    const url = "/dashboard/fotos/miniatura?id=" + id;
    const thumbnail = video
      ? durations.has(id)
        ? url + "&tipo=portada" + (seconds == null ? "" : "&duracion=" + seconds)
        : null
      : photos.has(id + ".webp")
        ? url
        : hasOriginal && !row.completed_at
          ? url + "&tipo=privada"
          : null;
    return {
      id,
      name: row.original_name,
      guest: row.guest_name?.trim() || "Invitado",
      createdAt: row.created_at,
      size: Number(row.file_size),
      video,
      confirmed: Boolean(row.completed_at),
      hasOriginal,
      thumbnail,
      seconds,
      playback: video && copies.has(id + ".mp4") ? url + "&tipo=video" : null,
      processing:
        row.preview_status === "processing" && Date.parse(row.preview_attempted_at) > Date.now() - 600000,
    };
  });
}
