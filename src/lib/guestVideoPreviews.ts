import "server-only";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Upload } from "tus-js-client";
import { createVideoPoster, probeVideo, transcodeVideo } from "@/lib/videoTranscode";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { PHOTO_BUCKET, VIDEO_PLAYBACK_BUCKET, VIDEO_POSTER_BUCKET } from "@/lib/guestPhotos";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function uploadPlayback(path: string, id: string, size: number) {
  const admin = getSupabaseAdmin();
  if (size <= 6 * 1024 * 1024) {
    const result = await admin.storage.from(VIDEO_PLAYBACK_BUCKET).upload(`${id}.mp4`, await readFile(path), { contentType: "video/mp4", upsert: false, cacheControl: "3600" });
    if (result.error) throw result.error;
    return;
  }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error("Video storage is not configured");
  const storageUrl = new URL(base);
  if (storageUrl.hostname.endsWith(".supabase.co")) storageUrl.hostname = storageUrl.hostname.replace(/\.supabase\.co$/, ".storage.supabase.co");
  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(createReadStream(path), {
      endpoint: `${storageUrl.origin}/storage/v1/upload/resumable`,
      headers: { authorization: `Bearer ${key}`, apikey: key },
      metadata: { bucketName: VIDEO_PLAYBACK_BUCKET, objectName: `${id}.mp4`, contentType: "video/mp4", cacheControl: "3600" },
      uploadSize: size, chunkSize: 6 * 1024 * 1024, retryDelays: [0, 3000, 5000, 10000],
      onError: () => reject(new Error("Could not upload optimized video")), onSuccess: () => resolve(),
    });
    upload.start();
  });
}

// Restore a missing poster from the playback copy, never from the original.
async function ensureVideoPoster(id: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  const posters = admin.storage.from(VIDEO_POSTER_BUCKET);
  const existing = await posters.list("", { search: id, limit: 100 });
  if (existing.error) throw existing.error;
  if (existing.data.some(file => file.name === `${id}.jpg` || file.name.startsWith(`${id}-`))) return true;
  const signed = await admin.storage.from(VIDEO_PLAYBACK_BUCKET).createSignedUrl(`${id}.mp4`, 600);
  if (signed.error || !signed.data) throw new Error("Playback copy unavailable");
  const directory = await mkdtemp(join(tmpdir(), "wedding-poster-"));
  try {
    const poster = join(directory, "poster.jpg");
    const metadata = await probeVideo(signed.data.signedUrl, "mov");
    await createVideoPoster(signed.data.signedUrl, metadata.duration, poster);
    const result = await posters.upload(`${id}-${Math.round(metadata.duration)}.jpg`, await readFile(poster), { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
    if (result.error) throw result.error;
    return true;
  } finally { await rm(directory, { recursive: true, force: true }); }
}

// Reads the original only. A video is published only after duration and audio checks.
export async function createGuestVideoPreview(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const admin = getSupabaseAdmin();
  const playback = admin.storage.from(VIDEO_PLAYBACK_BUCKET);
  const existing = await playback.list("", { search: `${id}.mp4`, limit: 100 });
  if (existing.error) throw existing.error;
  if (existing.data.some(file => file.name === `${id}.mp4`)) {
    try { await ensureVideoPoster(id); } catch { console.error("Could not create video poster", id); }
    return true;
  }

  const now = new Date();
  const stale = new Date(now.getTime() - 10 * 60_000).toISOString();
  const claim = await admin.from("wedding_guest_photos")
    .update({ preview_status: "processing", preview_attempted_at: now.toISOString() })
    .eq("id", id).like("content_type", "video/%").not("completed_at", "is", null)
    .or(`preview_status.eq.pending,and(preview_status.eq.failed,preview_attempted_at.is.null),and(preview_status.eq.failed,preview_attempted_at.lt.${stale}),and(preview_status.eq.processing,preview_attempted_at.lt.${stale})`)
    .select("object_path,content_type").maybeSingle();
  if (claim.error) throw claim.error;
  if (!claim.data) return false;
  const directory = await mkdtemp(join(tmpdir(), "wedding-video-"));
  const output = join(directory, "playback.mp4");
  const poster = join(directory, "poster.jpg");
  try {
    const source = await admin.storage.from(PHOTO_BUCKET).createSignedUrl(claim.data.object_path, 3600);
    if (source.error || !source.data) throw new Error("Original video unavailable");
    const converted = await transcodeVideo(source.data.signedUrl, claim.data.content_type, output);
    await uploadPlayback(output, id, converted.size);
    const uploaded = await playback.info(`${id}.mp4`);
    if (uploaded.error || uploaded.data?.size !== converted.size) throw new Error("Optimized video upload could not be verified");
    try {
      await createVideoPoster(output, converted.duration, poster);
      const posterUpload = await admin.storage.from(VIDEO_POSTER_BUCKET).upload(`${id}-${Math.round(converted.duration)}.jpg`, await readFile(poster), { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
      if (posterUpload.error) throw posterUpload.error;
    } catch { console.error("Could not create video poster", id); }
    await admin.from("wedding_guest_photos").update({ preview_status: "ready" }).eq("id", id).eq("preview_attempted_at", now.toISOString());
    return true;
  } catch {
    console.error("Video preview failed", id);
    await admin.from("wedding_guest_photos").update({ preview_status: "failed" }).eq("id", id).eq("preview_attempted_at", now.toISOString());
    return false;
  } finally { await rm(directory, { recursive: true, force: true }); }
}
